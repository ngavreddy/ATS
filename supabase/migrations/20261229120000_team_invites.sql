-- Team invites: owners and admins invite people with a link. Each link works once and expires after 14 days.
-- Run this once in the Supabase SQL Editor, after the Update 3 file.

create table invitations (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  email text not null check (email = lower(email) and position('@' in email) > 1),
  role text not null default 'recruiter' check (role in ('recruiter', 'admin')),
  token_hash text not null unique,                 -- the link carries a secret; only its hash is stored
  invited_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id),
  revoked_at timestamptz
);

-- One pending invitation per person per agency
create unique index invitations_one_pending on invitations (agency_id, email)
  where accepted_at is null and revoked_at is null;

alter table invitations enable row level security;
grant select, insert, update on invitations to authenticated, service_role;

create policy "admins_read" on invitations for select
  using (agency_id in (select my_agencies()) and is_agency_admin(agency_id));

-- Admins can invite recruiters. Only owners can invite admins.
create policy "admins_invite" on invitations for insert
  with check (
    agency_id in (select my_agencies())
    and is_agency_admin(agency_id)
    and invited_by = auth.uid()
    and (role = 'recruiter' or exists (
      select 1 from members m where m.agency_id = invitations.agency_id and m.user_id = auth.uid() and m.role = 'owner'))
  );

create policy "admins_revoke" on invitations for update
  using (agency_id in (select my_agencies()) and is_agency_admin(agency_id))
  with check (agency_id in (select my_agencies()) and is_agency_admin(agency_id));

-- Signed-in people can only revoke a pending invitation. Accepting uses the server's own key and is not affected.
create function guard_invitation() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and (
       (new.agency_id, new.email, new.role, new.token_hash, new.invited_by, new.created_at, new.expires_at,
        new.accepted_at, new.accepted_by)
         is distinct from
       (old.agency_id, old.email, old.role, old.token_hash, old.invited_by, old.created_at, old.expires_at,
        old.accepted_at, old.accepted_by)
    or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
    or (new.revoked_at is not null and old.accepted_at is not null)
  ) then
    raise exception 'Only a pending invitation can be revoked';
  end if;
  return new;
end $$;

create trigger invitations_guard before update on invitations
for each row execute function guard_invitation();
