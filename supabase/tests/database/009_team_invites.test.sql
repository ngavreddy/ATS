-- Team invitations: who can create, see and revoke them, and what can never be changed
begin;
select plan(24);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'owner@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'admin@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'rec@example.com'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'new@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'other@example.com');
insert into agencies (id, name) values ('a0000000-0000-0000-0000-00000000000a', 'A'), ('b0000000-0000-0000-0000-00000000000b', 'B');
insert into members (agency_id, user_id, role) values
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000002', 'admin'),
  ('a0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000003', 'recruiter'),
  ('b0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'owner');

-- ── Owner ───────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select lives_ok($$ insert into invitations (id, agency_id, email, role, token_hash, expires_at) values
  ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-00000000000a', 'newadmin@example.com', 'admin', 'h1', now() + interval '14 days') $$,
  'an owner can invite an admin');
select throws_ok($$ insert into invitations (agency_id, email, role, token_hash, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'boss@example.com', 'owner', 'h2', now() + interval '14 days') $$,
  '23514', null, 'nobody can be invited as an owner');
select throws_ok($$ insert into invitations (agency_id, email, token_hash, expires_at) values
  ('b0000000-0000-0000-0000-00000000000b', 'x@example.com', 'h3', now() + interval '14 days') $$,
  '42501', null, 'an owner cannot invite people into another agency');

-- ── Admin ───────────────────────────────────────────────
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
select lives_ok($$ insert into invitations (id, agency_id, email, token_hash, expires_at) values
  ('10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-00000000000a', 'new@example.com', 'h4', now() + interval '14 days') $$,
  'an admin can invite a recruiter');
select throws_ok($$ insert into invitations (agency_id, email, role, token_hash, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'x@example.com', 'admin', 'h5', now() + interval '14 days') $$,
  '42501', null, 'an admin cannot invite another admin');
select throws_ok($$ insert into invitations (agency_id, email, token_hash, expires_at, invited_by) values
  ('a0000000-0000-0000-0000-00000000000a', 'x@example.com', 'h6', now() + interval '14 days', 'aaaaaaaa-0000-0000-0000-000000000001') $$,
  '42501', null, 'an invitation cannot be made in someone else''s name');
select throws_ok($$ insert into invitations (agency_id, email, token_hash, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'new@example.com', 'h7', now() + interval '14 days') $$,
  '23505', null, 'one pending invitation per person');
select throws_ok($$ update invitations set role = 'admin' where id = '10000000-0000-0000-0000-000000000002' $$,
  'P0001', 'Only a pending invitation can be revoked', 'an admin cannot turn a recruiter invitation into an admin one');
select throws_ok($$ update invitations set email = 'x@example.com' where id = '10000000-0000-0000-0000-000000000002' $$,
  'P0001', 'Only a pending invitation can be revoked', 'the invited email cannot be changed');
select throws_ok($$ update invitations set expires_at = now() + interval '10 years' where id = '10000000-0000-0000-0000-000000000002' $$,
  'P0001', 'Only a pending invitation can be revoked', 'the expiry cannot be extended');

-- ── Recruiter ───────────────────────────────────────────
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000003';
select throws_ok($$ insert into invitations (agency_id, email, token_hash, expires_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'x@example.com', 'h8', now() + interval '14 days') $$,
  '42501', null, 'a recruiter cannot invite anyone');
select is((select count(*) from invitations), 0::bigint, 'a recruiter cannot see invitations');
update invitations set revoked_at = now();
update members set role = 'owner' where user_id = 'aaaaaaaa-0000-0000-0000-000000000003';

-- ── Another agency ──────────────────────────────────────
set local request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
select is((select count(*) from invitations), 0::bigint, 'another agency''s owner cannot see them');
update invitations set revoked_at = now();

-- ── Not signed in ───────────────────────────────────────
set local role anon;
set local request.jwt.claim.sub = '';
create function pg_temp.anon_sees() returns bigint language plpgsql as $$
begin
  return (select count(*) from public.invitations);
exception when insufficient_privilege then return 0;
end $$;
select is(pg_temp.anon_sees(), 0::bigint, 'someone who is not signed in cannot see them');

reset role;
select is((select count(*) from invitations where revoked_at is null), 2::bigint, 'recruiters and other agencies could not revoke anything');
select is((select role from members where user_id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'recruiter', 'a recruiter cannot promote themselves');

-- ── Revoking ────────────────────────────────────────────
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
select lives_ok($$ update invitations set revoked_at = now() where id = '10000000-0000-0000-0000-000000000002' $$, 'an admin can revoke a pending invitation');
select isnt((select revoked_at from invitations where id = '10000000-0000-0000-0000-000000000002'), null, 'and it is recorded as revoked');
select throws_ok($$ update invitations set revoked_at = null where id = '10000000-0000-0000-0000-000000000002' $$,
  'P0001', 'Only a pending invitation can be revoked', 'a revoked invitation cannot be brought back');
select lives_ok($$ insert into invitations (id, agency_id, email, token_hash, expires_at) values
  ('10000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-00000000000a', 'new@example.com', 'h9', now() + interval '14 days') $$,
  'the same person can be invited again after a revoke');
select throws_ok($$ update invitations set accepted_at = now() where id = '10000000-0000-0000-0000-000000000003' $$,
  'P0001', 'Only a pending invitation can be revoked', 'an admin cannot mark an invitation accepted');
delete from invitations;
select is((select count(*) from invitations), 3::bigint, 'a signed-in person cannot delete invitations');

-- ── Accepting, the way the server does it ───────────────
set local role service_role;
set local request.jwt.claim.sub = '';
select lives_ok($$ update invitations set accepted_at = now(), accepted_by = 'aaaaaaaa-0000-0000-0000-000000000004'
  where id = '10000000-0000-0000-0000-000000000003' $$, 'the server can accept an invitation');

set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select throws_ok($$ update invitations set revoked_at = now() where id = '10000000-0000-0000-0000-000000000003' $$,
  'P0001', 'Only a pending invitation can be revoked', 'an accepted invitation cannot be revoked');

select * from finish();
rollback;
