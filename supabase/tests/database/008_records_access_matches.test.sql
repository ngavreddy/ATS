-- Permanent submittal records, hiring manager responses, recruiter approvals, confidential reqs, anonymous matches
begin;
select plan(48);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'owner@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'rec1@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'rec2@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'other@example.com');
insert into agencies (id, name) values ('a0000000-0000-0000-0000-00000000000a', 'A'), ('b0000000-0000-0000-0000-00000000000b', 'B');
insert into members (agency_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000002', 'recruiter'),
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000003', 'recruiter'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'owner');
insert into clients (id, agency_id, name) values ('c0000000-0000-0000-0000-00000000000a', 'a0000000-0000-0000-0000-00000000000a', 'Northwind');
insert into contacts (id, agency_id, client_id, name, email) values
  ('ca000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'c0000000-0000-0000-0000-00000000000a', 'Dana', 'dana@example.com');
insert into candidates (id, agency_id, first_name, last_name, city, state, resume_path, resume_filename, open_to_match) values
  ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'Priya', 'Raman', 'Chicago', 'IL', 'a/1.pdf', 'priya.pdf', true),
  ('d0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'Kenji', 'Wat', 'Chicago', 'IL', null, null, false);

-- Everything below runs as recruiter 1, the way the app does
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
select lives_ok($$ insert into reqs (id, client_id, hiring_manager_id, title, pay_min, pay_max, benefits_summary, status, confidential, workflow) values
  ('e0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-00000000000a', 'ca000000-0000-0000-0000-000000000001', 'Secret', 1, 2, 'x', 'live', true,
   '[{"name":"Submitted"},{"name":"Client review","waits_on":"client"},{"name":"Interview 1","waits_on":"client","scorecard":true},{"name":"Offer"}]') $$,
  'a recruiter can create a confidential req');

-- ── Recruiter approval of criteria ──────────────────────
insert into req_criteria_sets (id, req_id, version, criteria) values
  ('c5000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 1, '[{"id":"1","name":"Spark","kind":"must","weight":3,"definition":"x"}]');
select throws_ok($$ update req_criteria_sets set status = 'approved' where id = 'c5000000-0000-0000-0000-000000000001' $$,
  'P0001', 'Say how the criteria were confirmed: live call, email, or internal', 'a recruiter must say how criteria were confirmed');
select lives_ok($$ update req_criteria_sets set status = 'approved', approval_method = 'live_call', approved_by_contact_id = 'ca000000-0000-0000-0000-000000000001', approved_at = '2020-01-01'
  where id = 'c5000000-0000-0000-0000-000000000001' $$, 'a recruiter can approve after a live call');
select is((select approved_by_user from req_criteria_sets), 'aaaaaaaa-0000-0000-0000-000000000002'::uuid, 'the approval is recorded as the recruiter''s');
select is((select approved_by_contact_id from req_criteria_sets), null, 'and never as the hiring manager''s');
select is((select approved_at from req_criteria_sets), now(), 'with the real time');
select throws_ok($$ update req_criteria_sets set approval_method = 'email' $$, 'P0001', null, 'an approval cannot be rewritten');

-- ── The permanent record ────────────────────────────────
insert into submissions (id, candidate_id, req_id, stage_name, candidate_consent_at, introduced_at, submitted_by) values
  ('50000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Submitted', '2020-01-01', '2020-01-01', 'aaaaaaaa-0000-0000-0000-000000000003');
select is((select introduced_at from submissions), now(), 'a backdated introduction is replaced with the real time');
select is((select candidate_consent_at from submissions), now(), 'so is a backdated consent');
select is((select submitted_by from submissions), 'aaaaaaaa-0000-0000-0000-000000000002'::uuid, 'the real recruiter is recorded');
select is((select detail ->> 'resume_filename' from submission_events where kind = 'submitted'), 'priya.pdf', 'the log snapshots what was submitted');
select throws_ok($$ update submissions set introduced_at = '2020-01-01' $$, 'P0001', null, 'an introduction cannot be backdated later');
select throws_ok($$ delete from submissions $$, '23503', null, 'a submittal cannot be deleted');
select throws_ok($$ delete from candidates where id = 'd0000000-0000-0000-0000-000000000001' $$, '23503', null, 'nor removed by deleting the candidate');
select throws_ok($$ delete from reqs $$, '23503', null, 'nor by deleting the req');
select throws_ok($$ insert into submission_events (agency_id, submission_id, kind) values ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'fake') $$,
  '42501', null, 'a recruiter cannot add history by hand');
update submission_events set kind = 'x';
select is((select count(*) from submission_events where kind = 'x'), 0::bigint, 'or edit it');
select throws_ok($$ select log_submission_event('50000000-0000-0000-0000-000000000001', 'client_opened') $$, '42501', null, 'or call the server''s logging function');
select throws_ok($$ insert into feedback (agency_id, submission_id, decision) values ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'interview') $$,
  '42501', null, 'a recruiter cannot write hiring manager feedback');
select throws_ok($$ insert into feedback_links (agency_id, contact_id, token_hash, expires_at) values ('a0000000-0000-0000-0000-00000000000a', 'ca000000-0000-0000-0000-000000000001', 'x', now()) $$,
  '42501', null, 'or make a hiring manager link');
select throws_ok($$ update submissions set client_responded_at = now(), client_response = 'yes' $$, 'P0001', null, 'or fake a response');
reset role;
select throws_ok($$ update submission_events set created_at = '2020-01-01' $$, 'P0001', null, 'not even the server can edit history');
select throws_ok($$ delete from submission_events $$, 'P0001', null, 'or delete it');

-- ── A pass is feedback. The recruiter acts ──────────────
set local request.jwt.claim.sub = '';
set local role service_role;
update submissions set stage_index = 1, stage_name = 'Client review';
select lives_ok($$ insert into feedback (agency_id, submission_id, contact_id, decision, reason_code, comment) values
  ('a0000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001', 'pass', 'Compensation mismatch', 'Too senior') $$, 'the server records a pass');
select lives_ok($$ select log_submission_event('50000000-0000-0000-0000-000000000001', 'client_opened', null, 'ca000000-0000-0000-0000-000000000001');
                   select log_submission_event('50000000-0000-0000-0000-000000000001', 'client_opened', null, 'ca000000-0000-0000-0000-000000000001') $$, 'opening twice is fine');
reset role;
select is((select count(*) from submission_events where kind = 'client_opened'), 1::bigint, 'and is logged once');
select is((select status || stage_index from submissions), 'active1', 'a pass moves nothing');
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
select is((select detail from today_queue where kind = 'hm_response'), 'Passed: Compensation mismatch. "Too senior"', 'the recruiter sees it on Today, with the reason');
update submissions set client_responded_at = null;
select is((select count(*) from today_queue where kind = 'hm_response'), 0::bigint, 'asking again clears it');
select is((select count(*) from submission_events where kind = 'reopened'), 1::bigint, 'and is logged');
select is((select count(*) from feedback), 1::bigint, 'the original feedback stays');
select lives_ok($$ update submissions set stage_index = 2, stage_name = 'Interview 1' $$, 'the recruiter can move the candidate on');
select is((select count(*) from scorecards), 1::bigint, 'which still opens the scorecard');
update scorecards set submitted_at = now(), recommendation = 'pass';
select is((select count(*) from scorecards where submitted_at is not null), 0::bigint, 'a recruiter cannot fill in the hiring manager''s scorecard');
reset role;
set local request.jwt.claim.sub = '';
set local role service_role;
update scorecards set submitted_at = now(), recommendation = 'pass', comment = 'Not deep enough';
reset role;
select is((select client_response from submissions), 'Interview 1 scorecard: pass. "Not deep enough"', 'a scorecard pass is feedback for the recruiter');
select is((select stage_index from submissions), 2, 'and moves nobody');
set local role authenticated;

-- ── Confidential reqs ───────────────────────────────────
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000003';
select is((select count(*) from reqs) + (select count(*) from submissions) + (select count(*) from submission_events) + (select count(*) from req_versions)
  + (select count(*) from req_criteria_sets) + (select count(*) from feedback) + (select count(*) from scorecards) + (select count(*) from today_queue), 0::bigint,
  'another recruiter sees nothing about a confidential req');
select throws_ok($$ insert into req_team (req_id, user_id) values ('e0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003') $$, '42501', null, 'and cannot add themselves');
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select is((select count(*) from reqs), 1::bigint, 'the agency owner sees it');
select throws_ok($$ insert into req_team (req_id, user_id) values ('e0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001') $$, '42501', null, 'nobody outside the agency can be added');
insert into req_team (req_id, user_id) values ('e0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003');
select is((select count(*) from agency_people()), 3::bigint, 'the picker lists only your agency');
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000003';
select is((select count(*) from reqs), 1::bigint, 'once added, the recruiter sees it');

-- ── Anonymous matches ───────────────────────────────────
select throws_ok($$ insert into match_suggestions (req_id, candidate_id, alias, card) values ('e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002', 'K', '{}') $$,
  'P0001', 'This candidate has not agreed to be shown anonymously to clients', 'no consent, no match');
update candidates set open_to_match = true where id = 'd0000000-0000-0000-0000-000000000002';
select is((select open_to_match_at from candidates where id = 'd0000000-0000-0000-0000-000000000002'), now(), 'consent to matching is dated');
select lives_ok($$ insert into match_suggestions (req_id, candidate_id, alias, card) values ('e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000002', 'K', '{}') $$, 'with consent it can be shared');
update candidates set open_to_match = false where id = 'd0000000-0000-0000-0000-000000000002';
select is((select status from match_suggestions), 'withdrawn', 'withdrawing consent takes it down');
update candidates set open_to_match = true where id = 'd0000000-0000-0000-0000-000000000002';
update match_suggestions set status = 'shared';
insert into submissions (candidate_id, req_id, stage_name, candidate_consent_at) values ('d0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000001', 'Submitted', now());
select is((select status from match_suggestions), 'submitted', 'submitting the person turns the match into a submittal');
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select is((select count(*) from match_suggestions) + (select count(*) from req_team), 0::bigint, 'another agency sees none of it');

reset role;
select * from finish();
rollback;
