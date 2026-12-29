-- UPDATE 3
--   1. A permanent submittal record: timestamps set by the database, history that cannot be edited or deleted
--   2. Hiring manager responses are recorded as feedback. The recruiter decides what happens next
--   3. Recruiters can approve criteria (live call, email, or internally), always labelled as the recruiter's approval
--   4. Confidential reqs, visible only to their owner, agency owners/admins, and people added to the req
--   5. Anonymous match suggestions, kept separate from submitted candidates
-- Run this whole file once in the Supabase SQL Editor. If any part fails, none of it is applied.

-- ═══ WHO CAN SEE A REQ ══════════════════════════════════════════════════════
alter table reqs add column confidential boolean not null default false;

create table req_team (
  req_id uuid not null references reqs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  agency_id uuid not null default current_agency() references agencies(id),
  added_by uuid default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (req_id, user_id)
);
alter table req_team enable row level security;
grant select, insert, update, delete on req_team to authenticated, service_role;

create function is_agency_admin(a uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where agency_id = a and user_id = auth.uid() and role in ('owner', 'admin'))
$$;
create function is_agency_member(a uuid, u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select a in (select my_agencies()) and exists (select 1 from members where agency_id = a and user_id = u)
$$;
create function on_req_team(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from req_team where req_id = r and user_id = auth.uid())
$$;
create function can_see_req(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from reqs q where q.id = r and q.agency_id in (select my_agencies())
      and (not q.confidential or q.owner_id = auth.uid() or is_agency_admin(q.agency_id) or on_req_team(q.id)))
$$;
create function can_see_submission(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from submissions x where x.id = s and can_see_req(x.req_id))
$$;

-- Names for the "who can see this req" picker. Only people in your own agency.
create function agency_people() returns table (user_id uuid, email text, role text)
language sql stable security definer set search_path = public as $$
  select m.user_id, u.email::text, m.role from members m join auth.users u on u.id = m.user_id
  where m.agency_id in (select my_agencies()) order by u.email
$$;

drop policy "tenant_rw" on reqs;
create policy "req_access" on reqs for all
  using (agency_id in (select my_agencies())
    and (not confidential or owner_id = auth.uid() or is_agency_admin(agency_id) or on_req_team(id)))
  with check (agency_id in (select my_agencies())
    and (not confidential or owner_id = auth.uid() or is_agency_admin(agency_id) or on_req_team(id)));

create policy "req_access" on req_team for all
  using (can_see_req(req_id))
  with check (can_see_req(req_id) and is_agency_member(agency_id, user_id));

-- Everything that hangs off a req follows the req
do $$
declare t text;
begin
  foreach t in array array['req_versions', 'req_criteria_sets', 'submissions'] loop
    execute format('drop policy "tenant_rw" on %I', t);
    execute format('create policy "req_access" on %I for all
      using (agency_id in (select my_agencies()) and can_see_req(req_id))
      with check (agency_id in (select my_agencies()) and can_see_req(req_id))', t);
  end loop;
  foreach t in array array['submission_assessments', 'scorecards', 'placements'] loop
    execute format('drop policy "tenant_rw" on %I', t);
    execute format('create policy "req_access" on %I for all
      using (agency_id in (select my_agencies()) and can_see_submission(submission_id))
      with check (agency_id in (select my_agencies()) and can_see_submission(submission_id))', t);
  end loop;
end $$;

drop policy "tenant_rw" on notes;
create policy "req_access" on notes for all
  using (agency_id in (select my_agencies()) and (submission_id is null or can_see_submission(submission_id)))
  with check (agency_id in (select my_agencies()) and (submission_id is null or can_see_submission(submission_id)));

drop policy "tenant_rw" on invoices;
create policy "req_access" on invoices for all
  using (agency_id in (select my_agencies()) and placement_id in (select id from placements))
  with check (agency_id in (select my_agencies()) and placement_id in (select id from placements));

drop policy "tenant_rw" on ai_audit_log;
create policy "req_access" on ai_audit_log for all
  using (agency_id in (select my_agencies()) and (ref_type is distinct from 'req' or can_see_req(ref_id)))
  with check (agency_id in (select my_agencies()) and (ref_type is distinct from 'req' or can_see_req(ref_id)));

-- ═══ THE PERMANENT SUBMITTAL RECORD ═════════════════════════════════════════
alter table submissions
  add column submitted_by uuid references auth.users(id) default auth.uid(),
  add column submittal_note text,                 -- what the hiring manager reads
  add column resume_path text,                    -- the exact file that was submitted
  add column resume_filename text,
  add column client_responded_at timestamptz,     -- set when the hiring manager answers, cleared when the recruiter acts
  add column client_response text;

alter table submission_events
  add column actor_type text not null default 'system'
    check (actor_type in ('recruiter', 'hiring_manager', 'system', 'backfill')),
  add column actor_user_id uuid,
  add column actor_contact_id uuid references contacts(id);

-- Emails are often opened by security scanners, so an "opened" event is kept once, as supporting evidence only
create unique index submission_events_once on submission_events (submission_id, kind)
  where kind in ('submitted', 'client_opened', 'resume_opened');

-- Facts are stamped by the database, never taken from the browser. The database owner (SQL Editor) may
-- import past submittals with their real dates; the log still shows when each one was actually recorded.
create function stamp_submission() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user not in ('postgres', 'supabase_admin') then
    new.introduced_at := now();
    new.created_at := now();
    new.stage_entered_at := now();
    if new.candidate_consent_at is not null then new.candidate_consent_at := now(); end if;
    new.submitted_by := auth.uid();
    new.client_responded_at := null;
    new.client_response := null;
  end if;
  select c.resume_path, c.resume_filename into new.resume_path, new.resume_filename from candidates c where c.id = new.candidate_id;
  return new;
end $$;
create trigger submissions_a_stamp before insert on submissions
for each row execute function stamp_submission();

create function guard_submission() returns trigger language plpgsql set search_path = public as $$
begin
  if (new.agency_id, new.candidate_id, new.req_id) is distinct from (old.agency_id, old.candidate_id, old.req_id)
     or new.introduced_at is distinct from old.introduced_at
     or new.candidate_consent_at is distinct from old.candidate_consent_at
     or new.created_at is distinct from old.created_at
     or new.submitted_by is distinct from old.submitted_by
     or new.submittal_note is distinct from old.submittal_note
     or new.resume_path is distinct from old.resume_path
     or new.resume_filename is distinct from old.resume_filename then
    raise exception 'The submittal record is permanent and cannot be changed';
  end if;
  -- A signed-in recruiter can clear a hiring manager's response by acting on it, but can never write one
  if auth.uid() is not null and (
       (new.client_responded_at is not null and new.client_responded_at is distinct from old.client_responded_at)
    or (new.client_response is not null and new.client_response is distinct from old.client_response)) then
    raise exception 'Only the hiring manager can record their response';
  end if;
  return new;
end $$;
create trigger submissions_a_guard before update on submissions
for each row execute function guard_submission();

-- First entry in the log: a snapshot of what was introduced, to whom, by whom
create function log_submitted() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into submission_events (agency_id, submission_id, kind, actor_type, actor_user_id, detail)
  select new.agency_id, new.id, 'submitted', case when auth.uid() is null then 'system' else 'recruiter' end, auth.uid(),
    jsonb_build_object(
      'candidate', c.full_name, 'linkedin_url', c.linkedin_url, 'req', r.title, 'client', cl.name,
      'hiring_manager', h.name, 'introduced_at', new.introduced_at, 'consent_confirmed_at', new.candidate_consent_at,
      'resume_filename', new.resume_filename, 'resume_path', new.resume_path)
  from candidates c, reqs r join clients cl on cl.id = r.client_id left join contacts h on h.id = r.hiring_manager_id
  where c.id = new.candidate_id and r.id = new.req_id;
  update match_suggestions set status = 'submitted' where req_id = new.req_id and candidate_id = new.candidate_id;
  return new;
end $$;
create trigger submissions_log after insert on submissions
for each row execute function log_submitted();

create or replace function on_submission_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage_index is distinct from old.stage_index or new.status is distinct from old.status then
    new.stage_entered_at := now();
    new.nudge_count := 0;
    new.client_responded_at := null;
    new.client_response := null;
    insert into submission_events(agency_id, submission_id, kind, actor_type, actor_user_id, detail)
    values (new.agency_id, new.id, 'stage', case when auth.uid() is null then 'system' else 'recruiter' end, auth.uid(),
      jsonb_build_object('from', old.stage_name, 'to', new.stage_name, 'status', new.status, 'outcome', new.outcome));
  elsif old.client_responded_at is not null and new.client_responded_at is null then
    new.client_response := null;
    new.nudge_count := 0;
    new.stage_entered_at := now();
    insert into submission_events(agency_id, submission_id, kind, actor_type, actor_user_id, detail)
    values (new.agency_id, new.id, 'reopened', case when auth.uid() is null then 'system' else 'recruiter' end, auth.uid(),
      jsonb_build_object('previous_response', old.client_response));
  end if;
  return new;
end $$;

-- Written only by the server (emails sent, links opened)
create function log_submission_event(p_submission uuid, p_kind text, p_detail jsonb default null, p_contact uuid default null, p_user uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into submission_events (agency_id, submission_id, kind, actor_type, actor_contact_id, actor_user_id, detail)
  select s.agency_id, s.id, p_kind,
         case when p_contact is not null then 'hiring_manager' when p_user is not null then 'recruiter' else 'system' end,
         p_contact, p_user, p_detail
  from submissions s where s.id = p_submission
  on conflict do nothing
$$;
revoke all on function log_submission_event(uuid, text, jsonb, uuid, uuid) from public, anon, authenticated;
grant execute on function log_submission_event(uuid, text, jsonb, uuid, uuid) to service_role;

-- Submittals made before this update get a first log entry, clearly marked as added later
insert into submission_events (agency_id, submission_id, kind, actor_type, detail)
select s.agency_id, s.id, 'submitted', 'backfill',
  jsonb_build_object('candidate', c.full_name, 'req', r.title, 'client', cl.name, 'introduced_at', s.introduced_at,
    'consent_confirmed_at', s.candidate_consent_at, 'resume_filename', c.resume_filename, 'resume_path', c.resume_path,
    'note', 'Entry added when permanent records were introduced')
from submissions s join candidates c on c.id = s.candidate_id join reqs r on r.id = s.req_id join clients cl on cl.id = r.client_id;
alter table submissions disable trigger submissions_a_guard;
update submissions s set resume_path = c.resume_path, resume_filename = c.resume_filename from candidates c where c.id = s.candidate_id;
alter table submissions enable trigger submissions_a_guard;

-- Append-only: nobody edits or deletes history, including the app's own server
create function no_rewrite() returns trigger language plpgsql as $$
begin
  raise exception 'This history is permanent and cannot be changed or deleted';
end $$;
create trigger submission_events_permanent before update or delete on submission_events
for each row execute function no_rewrite();
create trigger submission_events_no_truncate before truncate on submission_events
for each statement execute function no_rewrite();
create trigger feedback_permanent before update or delete on feedback
for each row execute function no_rewrite();
create trigger feedback_no_truncate before truncate on feedback
for each statement execute function no_rewrite();

drop policy "tenant_rw" on submission_events;
create policy "read_only" on submission_events for select
  using (agency_id in (select my_agencies()) and can_see_submission(submission_id));
drop policy "tenant_rw" on feedback;
create policy "read_only" on feedback for select
  using (agency_id in (select my_agencies()) and can_see_submission(submission_id));
-- Only the server creates hiring manager links, so nobody can make one and answer as the hiring manager
drop policy "tenant_rw" on feedback_links;
create policy "read_only" on feedback_links for select using (agency_id in (select my_agencies()));

-- Deleting a candidate or a req can no longer take submittals and their history with it
alter table submission_events drop constraint submission_events_submission_id_fkey,
  add constraint submission_events_submission_id_fkey foreign key (submission_id) references submissions(id) on delete restrict;
alter table submissions drop constraint submissions_candidate_id_fkey,
  add constraint submissions_candidate_id_fkey foreign key (candidate_id) references candidates(id) on delete restrict;
alter table submissions drop constraint submissions_req_id_fkey,
  add constraint submissions_req_id_fkey foreign key (req_id) references reqs(id) on delete restrict;

-- Stored resumes cannot be swapped or removed after the fact (the app never needed either)
drop policy if exists "resumes_update" on storage.objects;
drop policy if exists "resumes_delete" on storage.objects;
-- The app does remove its own upload record when a file fails to store; that is a separate table and still works.

-- ═══ HIRING MANAGER RESPONSES ═══════════════════════════════════════════════
alter table feedback drop constraint feedback_decision_check;
alter table feedback
  add constraint feedback_decision_check check (decision in ('interview', 'pass', 'already_known')),
  add column claimed_on date,          -- "already in our system": the date the client says they first had this person
  add column claimed_source text;

create function on_feedback() returns trigger language plpgsql security definer set search_path = public as $$
declare txt text;
begin
  txt := case new.decision
    when 'interview' then 'Wants to interview'
    when 'pass' then 'Passed: ' || coalesce(new.reason_code, 'no reason given')
    else 'Says this person was already in their system'
      || coalesce(' since ' || to_char(new.claimed_on, 'Mon FMDD, YYYY'), ', no date given')
      || coalesce(' (' || new.claimed_source || ')', '') end
    || coalesce('. "' || new.comment || '"', '');
  insert into submission_events (agency_id, submission_id, kind, actor_type, actor_contact_id, detail)
  values (new.agency_id, new.submission_id, 'hm_' || new.decision, 'hiring_manager', new.contact_id,
    jsonb_strip_nulls(jsonb_build_object('reason', new.reason_code, 'comment', new.comment,
      'client_claims_since', new.claimed_on, 'client_claims_source', new.claimed_source)));
  update submissions set client_responded_at = now(), client_response = txt where id = new.submission_id;
  return new;
end $$;
create trigger feedback_log after insert on feedback for each row execute function on_feedback();

create function on_scorecard_submitted() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into submission_events (agency_id, submission_id, kind, actor_type, actor_contact_id, detail)
  values (new.agency_id, new.submission_id, 'scorecard', 'hiring_manager', new.contact_id,
    jsonb_strip_nulls(jsonb_build_object('stage', new.stage_name, 'recommendation', new.recommendation, 'comment', new.comment)));
  update submissions set client_responded_at = now(),
    client_response = new.stage_name || ' scorecard: '
      || case new.recommendation when 'advance' then 'move forward' when 'another_round' then 'one more conversation' else 'pass' end
      || coalesce('. "' || new.comment || '"', '')
  where id = new.submission_id and status = 'active' and stage_name = new.stage_name;
  return new;
end $$;
create trigger scorecards_log after update on scorecards
for each row when (old.submitted_at is null and new.submitted_at is not null) execute function on_scorecard_submitted();

-- Scorecards are the hiring manager's. Recruiters read them; the database opens them; the server saves them.
drop policy "req_access" on scorecards;
create policy "read_only" on scorecards for select
  using (agency_id in (select my_agencies()) and can_see_submission(submission_id));
alter function open_scorecard() security definer;
alter function open_scorecard() set search_path = public;

-- Today: a response stays on the list until the recruiter acts, and stops counting as "waiting on client"
create or replace view today_queue with (security_invoker = true) as
with b as (
  select s.id as submission_id, s.agency_id, s.candidate_id, s.req_id,
         s.stage_index, s.stage_name, s.stage_entered_at, s.next_touch_at, s.next_touch_note,
         c.full_name as candidate_name, r.title as req_title, cl.name as client_name,
         r.workflow -> s.stage_index as stage,
         extract(epoch from now() - s.stage_entered_at) / 3600 as hrs,
         s.client_responded_at, s.client_response
  from submissions s
  join candidates c on c.id = s.candidate_id
  join reqs r on r.id = s.req_id
  join clients cl on cl.id = r.client_id
  where s.status = 'active'
)
select submission_id, agency_id, candidate_id, req_id, candidate_name, req_title, client_name,
       'client_feedback'::text as kind, stage_name as detail, hrs as hours, hrs - 24 as overdue_hours
from b where stage->>'waits_on' = 'client' and hrs >= 24 and client_responded_at is null
union all
select submission_id, agency_id, candidate_id, req_id, candidate_name, req_title, client_name,
       'stalled', stage_name, hrs, hrs - ((stage->>'sla_days')::int * 24)
from b where coalesce(stage->>'waits_on','') <> 'client'
  and stage->>'sla_days' is not null
  and hrs > (stage->>'sla_days')::int * 24
union all
select submission_id, agency_id, candidate_id, req_id, candidate_name, req_title, client_name,
       'touch', coalesce(next_touch_note, 'Follow up'),
       extract(epoch from now() - next_touch_at) / 3600,
       extract(epoch from now() - next_touch_at) / 3600
from b where next_touch_at <= now()
union all
select submission_id, agency_id, candidate_id, req_id, candidate_name, req_title, client_name,
       'hm_response', client_response,
       extract(epoch from now() - client_responded_at) / 3600,
       extract(epoch from now() - client_responded_at) / 3600
from b where client_responded_at is not null;

-- ═══ CRITERIA: RECRUITERS CAN APPROVE, AND IT ALWAYS SAYS SO ════════════════
alter table req_criteria_sets
  add column approved_by_user uuid references auth.users(id),
  add column approval_method text check (approval_method in ('hiring_manager_link', 'live_call', 'email', 'internal')),
  add column approval_note text;
alter table req_criteria_sets disable trigger criteria_guard;
update req_criteria_sets set approval_method = 'hiring_manager_link' where approved_by_contact_id is not null;
alter table req_criteria_sets enable trigger criteria_guard;

alter table req_criteria_sets drop constraint approved_by_hm;
alter table req_criteria_sets add constraint approved_by_someone check (
  status <> 'approved' or (approved_at is not null and num_nonnulls(approved_by_contact_id, approved_by_user) = 1)
);

create function stamp_criteria_approval() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status in ('approved', 'superseded') then
    if (new.approved_by_contact_id, new.approved_by_user, new.approved_at, new.approval_method, new.approval_note)
       is distinct from (old.approved_by_contact_id, old.approved_by_user, old.approved_at, old.approval_method, old.approval_note) then
      raise exception 'An approval cannot be rewritten. Create a new version instead';
    end if;
  elsif auth.uid() is not null and new.status = 'approved' then
    if coalesce(new.approval_method, '') not in ('live_call', 'email', 'internal') then
      raise exception 'Say how the criteria were confirmed: live call, email, or internal';
    end if;
    new.approved_by_user := auth.uid();     -- a signed-in recruiter can never approve in the hiring manager's name
    new.approved_by_contact_id := null;
    new.approved_at := now();
  end if;
  return new;
end $$;
create trigger criteria_approval_stamp before insert or update on req_criteria_sets
for each row execute function stamp_criteria_approval();

create or replace function require_approved_criteria() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from req_criteria_sets where req_id = new.req_id and status = 'approved') then
    raise exception 'The req criteria must be approved before candidates can be submitted';
  end if;
  return new;
end $$;

-- ═══ ANONYMOUS MATCHES ══════════════════════════════════════════════════════
-- "card" is the ONLY thing a hiring manager sees: a frozen, recruiter-checked profile with no name, employer or contact details.
create table match_suggestions (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null default current_agency() references agencies(id),
  req_id uuid not null references reqs(id) on delete cascade,
  candidate_id uuid not null references candidates(id) on delete cascade,
  alias text not null,
  card jsonb not null,
  status text not null default 'shared' check (status in ('shared', 'interested', 'not_interested', 'withdrawn', 'submitted')),
  hm_note text,
  shared_by uuid default auth.uid(),
  shared_at timestamptz not null default now(),
  responded_at timestamptz,
  responded_by_contact_id uuid references contacts(id),
  unique (req_id, candidate_id)
);
alter table match_suggestions enable row level security;
grant select, insert, update, delete on match_suggestions to authenticated, service_role;
create policy "req_access" on match_suggestions for all
  using (agency_id in (select my_agencies()) and can_see_req(req_id))
  with check (agency_id in (select my_agencies()) and can_see_req(req_id));

create function check_match() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 'shared' and not exists (
    select 1 from candidates where id = new.candidate_id and agency_id = new.agency_id and open_to_match) then
    raise exception 'This candidate has not agreed to be shown anonymously to clients';
  end if;
  return new;
end $$;
create trigger match_check before insert or update on match_suggestions
for each row execute function check_match();

-- Consent is dated, and withdrawing it removes the person from every hiring manager's page at once
create function open_to_match_change() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.open_to_match and (tg_op = 'INSERT' or not old.open_to_match) then new.open_to_match_at := now(); end if;
  if tg_op = 'UPDATE' and old.open_to_match and not new.open_to_match then
    update match_suggestions set status = 'withdrawn' where candidate_id = new.id and status in ('shared', 'interested', 'not_interested');
  end if;
  return new;
end $$;
create trigger candidates_open_to_match before insert or update of open_to_match on candidates
for each row execute function open_to_match_change();
