import { describe, it, expect } from 'vitest'
import { canChangeRole, canInvite, canManageTeam, canRemove, cleanEmail, inviteRole, invitationState, isRole } from '../team'

describe('team permissions', () => {
  it('only owners and admins manage the team', () => {
    expect(canManageTeam('owner')).toBe(true)
    expect(canManageTeam('admin')).toBe(true)
    expect(canManageTeam('recruiter')).toBe(false)
    expect(canManageTeam(null)).toBe(false)
  })

  it('admins invite recruiters, owners invite admins, nobody invites an owner', () => {
    expect(canInvite('admin', 'recruiter')).toBe(true)
    expect(canInvite('admin', 'admin')).toBe(false)
    expect(canInvite('owner', 'admin')).toBe(true)
    expect(canInvite('owner', 'owner')).toBe(false)
    expect(canInvite('recruiter', 'recruiter')).toBe(false)
  })

  it('owners remove anyone else; admins remove recruiters only', () => {
    expect(canRemove('owner', 'recruiter', false)).toBe(true)
    expect(canRemove('owner', 'admin', false)).toBe(true)
    expect(canRemove('owner', 'owner', false)).toBe(true)
    expect(canRemove('admin', 'recruiter', false)).toBe(true)
    expect(canRemove('admin', 'admin', false)).toBe(false)
    expect(canRemove('admin', 'owner', false)).toBe(false)
  })

  it('only owners change roles, and never their own', () => {
    expect(canChangeRole('owner', false)).toBe(true)
    expect(canChangeRole('owner', true)).toBe(false)
    expect(canChangeRole('admin', false)).toBe(false)
    expect(canChangeRole('recruiter', false)).toBe(false)
    expect(canChangeRole(null, false)).toBe(false)
    expect(isRole('admin')).toBe(true)
    expect(isRole('superuser')).toBe(false)
  })

  it('nobody removes themselves, and recruiters remove nobody', () => {
    expect(canRemove('owner', 'owner', true)).toBe(false)
    expect(canRemove('admin', 'recruiter', true)).toBe(false)
    expect(canRemove('recruiter', 'recruiter', false)).toBe(false)
  })
})

describe('invitation input', () => {
  it('an invite can never be made as an owner', () => {
    expect(inviteRole('admin')).toBe('admin')
    expect(inviteRole('recruiter')).toBe('recruiter')
    expect(inviteRole('owner')).toBe('recruiter')
    expect(inviteRole('')).toBe('recruiter')
  })

  it('cleans and checks email addresses', () => {
    expect(cleanEmail('  Jane.Doe@Example.com ')).toBe('jane.doe@example.com')
    expect(cleanEmail('not-an-email')).toBeNull()
    expect(cleanEmail('a b@example.com')).toBeNull()
    expect(cleanEmail('')).toBeNull()
  })

  it('reports whether an invitation is still usable', () => {
    const now = new Date('2026-12-29T12:00:00Z')
    const future = '2027-01-05T12:00:00Z'
    const past = '2026-12-01T12:00:00Z'
    expect(invitationState({ expires_at: future, accepted_at: null, revoked_at: null }, now)).toBe('pending')
    expect(invitationState({ expires_at: past, accepted_at: null, revoked_at: null }, now)).toBe('expired')
    expect(invitationState({ expires_at: future, accepted_at: '2026-12-28T00:00:00Z', revoked_at: null }, now)).toBe('accepted')
    expect(invitationState({ expires_at: future, accepted_at: null, revoked_at: '2026-12-28T00:00:00Z' }, now)).toBe('revoked')
  })
})
