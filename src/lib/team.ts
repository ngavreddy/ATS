// Team rules: who can invite, who can remove, and what a link looks like. Pure functions, so the tests can check them.
export type Role = 'owner' | 'admin' | 'recruiter'

export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', admin: 'Admin', recruiter: 'Recruiter' }
export const INVITE_DAYS = 14
export const MIN_PASSWORD_LENGTH = 10

export const canManageTeam = (role?: Role | null) => role === 'owner' || role === 'admin'

// Admins invite recruiters. Only owners invite admins.
export function canInvite(actor: Role | null | undefined, newRole: Role): boolean {
  if (newRole === 'owner') return false
  if (newRole === 'admin') return actor === 'owner'
  return canManageTeam(actor)
}

// Owners can remove anyone else. Admins can remove recruiters only. Nobody removes themselves here.
export function canRemove(actor: Role | null | undefined, target: Role, sameUser: boolean): boolean {
  if (sameUser || !canManageTeam(actor)) return false
  if (target === 'owner' || target === 'admin') return actor === 'owner'
  return true
}

// Only owners change roles, and never their own. That way the owner making the change always remains, so a team can't end up without one.
export const ROLES: Role[] = ['recruiter', 'admin', 'owner']
export function canChangeRole(actor: Role | null | undefined, sameUser: boolean): boolean {
  return actor === 'owner' && !sameUser
}
export const isRole = (raw: string): raw is Role => (ROLES as string[]).includes(raw)

// Anything that isn't "admin" becomes a recruiter, so a bad form value can never invite an owner.
export function inviteRole(raw: string): Role {
  return raw === 'admin' ? 'admin' : 'recruiter'
}

export function cleanEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase()
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null
  return e
}

export type InvitationStatus = 'pending' | 'expired' | 'accepted' | 'revoked'

export function invitationState(
  inv: { expires_at: string; accepted_at: string | null; revoked_at: string | null },
  now: Date = new Date(),
): InvitationStatus {
  if (inv.accepted_at) return 'accepted'
  if (inv.revoked_at) return 'revoked'
  if (new Date(inv.expires_at).getTime() <= now.getTime()) return 'expired'
  return 'pending'
}
