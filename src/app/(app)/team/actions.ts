'use server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { supabaseServer } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { newToken } from '@/lib/links'
import { esc, sendEmail } from '@/lib/email'
import { explainDbError } from '@/lib/db-errors'
import { failTo } from '@/lib/redirect-error'
import { one, readValues, retry, type FormState } from '@/lib/form-state'
import {
  canChangeRole, canInvite, canManageTeam, canRemove, cleanEmail, inviteRole, isRole, INVITE_DAYS, ROLE_LABEL, type Role,
} from '@/lib/team'

const PATH = '/team'

// The signed-in person and their agency. Everything on this page is scoped to that agency.
async function me() {
  const sb = await supabaseServer()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) redirect('/login')
  const { data: m } = await sb.from('members').select('agency_id, role')
    .eq('user_id', user.id).order('agency_id').limit(1).maybeSingle()
  return { sb, user, agencyId: (m?.agency_id ?? null) as string | null, role: (m?.role ?? null) as Role | null }
}

// Creates a single-use invitation link. The link is shown on screen, and emailed when email is set up.
export async function inviteMember(_prev: FormState, fd: FormData): Promise<FormState> {
  const values = readValues(fd)
  const { sb, user, agencyId, role } = await me()
  if (!agencyId || !canManageTeam(role)) return retry('Only owners and admins can invite people.', values)

  const email = cleanEmail(one(values.email))
  if (!email) return retry('Enter a valid email address.', values)
  const newRole = inviteRole(one(values.role))
  if (!canInvite(role, newRole)) return retry('Only an owner can invite an admin.', values)

  const { data: people } = await sb.rpc('agency_people')
  if ((people ?? []).some((p: { email: string | null }) => p.email?.toLowerCase() === email))
    return retry('That person is already on your team.', values)

  const { token, hash } = newToken()
  const expires = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString()
  const { error } = await sb.from('invitations').insert({
    agency_id: agencyId, email, role: newRole, token_hash: hash, invited_by: user.id, expires_at: expires,
  })
  if (error) {
    return retry(
      error.code === '23505'
        ? 'That email already has a pending invitation. Revoke it first, then invite again.'
        : explainDbError(error.message),
      values,
    )
  }

  // Email is optional. If it isn't set up, the link on screen is the way to send the invitation.
  let emailed = false
  const appUrl = process.env.APP_URL
  if (appUrl && process.env.RESEND_API_KEY) {
    try {
      const { data: agency } = await sb.from('agencies').select('name').eq('id', agencyId).maybeSingle()
      const name = esc(agency?.name ?? 'your team')
      const link = `${appUrl.replace(/\/$/, '')}/join/${token}`
      await sendEmail(
        email,
        `You're invited to ${agency?.name ?? 'the team'}`,
        `<p>You've been invited to ${name} as a ${ROLE_LABEL[newRole]}.</p>` +
        `<p><a href="${link}">Accept your invitation</a></p>` +
        `<p>The link works once and expires in ${INVITE_DAYS} days.</p>`,
      )
      emailed = true
    } catch {
      emailed = false
    }
  }

  revalidatePath(PATH)
  return {
    linkHref: `/join/${token}`,
    linkText: emailed
      ? `We emailed ${email}. You can also send this link yourself:`
      : `Send this link to ${email}. Email is not set up, so it was not sent for you:`,
    nonce: Date.now(),
  }
}

export async function revokeInvite(fd: FormData) {
  const { sb, agencyId, role } = await me()
  if (!agencyId || !canManageTeam(role)) failTo(PATH, 'Only owners and admins can do that.')
  const { error } = await sb.from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', String(fd.get('id')))
    .is('accepted_at', null)
    .is('revoked_at', null)
  if (error) failTo(PATH, error.message)
  revalidatePath(PATH)
}

// Removes a person from this agency. Their login stays, but it can no longer see anything here.
export async function removeMember(fd: FormData) {
  const { sb, user, agencyId, role } = await me()
  if (!agencyId || !canManageTeam(role)) failTo(PATH, 'Only owners and admins can remove people.')

  const userId = String(fd.get('user_id'))
  const { data: people, error } = await sb.rpc('agency_people')
  if (error) failTo(PATH, error.message)
  const target = (people ?? []).find((p: { user_id: string }) => p.user_id === userId)
  if (!target) failTo(PATH, 'That person is not on your team.')
  if (!canRemove(role, target.role as Role, userId === user.id)) failTo(PATH, 'You cannot remove that person.')

  const { error: e } = await supabaseAdmin().from('members').delete()
    .eq('agency_id', agencyId).eq('user_id', userId)
  if (e) failTo(PATH, e.message)
  revalidatePath(PATH)
}

export async function changeRole(fd: FormData) {
  const { sb, user, agencyId, role } = await me()
  const userId = String(fd.get('user_id'))
  const newRole = String(fd.get('role'))
  if (!agencyId || !canChangeRole(role, userId === user.id)) failTo(PATH, 'Only an owner can change roles, and not their own.')
  if (!isRole(newRole)) failTo(PATH, 'Choose a role from the list.')

  const { data: people, error } = await sb.rpc('agency_people')
  if (error) failTo(PATH, error.message)
  if (!(people ?? []).some((p: { user_id: string }) => p.user_id === userId)) failTo(PATH, 'That person is not on your team.')

  const { error: e } = await supabaseAdmin().from('members').update({ role: newRole })
    .eq('agency_id', agencyId).eq('user_id', userId)
  if (e) failTo(PATH, e.message)
  revalidatePath(PATH)
}
