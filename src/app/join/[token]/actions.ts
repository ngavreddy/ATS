'use server'
import { redirect } from 'next/navigation'
import { supabaseServer } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { loadInvitation, type Invitation } from '@/lib/invitations'
import { invitationState, MIN_PASSWORD_LENGTH } from '@/lib/team'

function back(token: string, message: string): never {
  redirect(`/join/${token}?error=${encodeURIComponent(message)}`)
}

// Adds the person to the agency and marks the invitation used. Uses the server's key, because the person is not a member yet.
async function join(inv: Invitation, userId: string): Promise<string | null> {
  const admin = supabaseAdmin()
  const { error } = await admin.from('members').upsert(
    { agency_id: inv.agency_id, user_id: userId, role: inv.role },
    { onConflict: 'agency_id,user_id', ignoreDuplicates: true },
  )
  if (error) return error.message
  const { error: e2 } = await admin.from('invitations')
    .update({ accepted_at: new Date().toISOString(), accepted_by: userId })
    .eq('id', inv.id).is('accepted_at', null)
  return e2?.message ?? null
}

// Signed in already, with the invited email: one click to join
export async function acceptSignedIn(fd: FormData) {
  const token = String(fd.get('token'))
  const inv = await loadInvitation(token)
  if (!inv || invitationState(inv) !== 'pending') back(token, 'This invitation is no longer valid. Ask for a new one.')
  const sb = await supabaseServer()
  const { data: { user } } = await sb.auth.getUser()
  if (!user || user.email?.toLowerCase() !== inv.email) redirect(`/join/${token}`)
  const err = await join(inv, user.id)
  if (err) back(token, err)
  redirect('/today')
}

// New person: they choose a password. The email is the one the invitation was sent to.
export async function acceptNew(fd: FormData) {
  const token = String(fd.get('token'))
  const password = String(fd.get('password'))
  const inv = await loadInvitation(token)
  if (!inv || invitationState(inv) !== 'pending') back(token, 'This invitation is no longer valid. Ask for a new one.')
  if (password.length < MIN_PASSWORD_LENGTH) back(token, `Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`)

  const admin = supabaseAdmin()
  const { data: created, error } = await admin.auth.admin.createUser({
    email: inv.email, password, email_confirm: true,
  })
  if (error || !created?.user) {
    const exists = /already|registered|exists/i.test(error?.message ?? '')
    back(token, exists
      ? 'An account with this email already exists. Sign in first, then open this link again.'
      : (error?.message ?? 'Could not create the account.'))
  }

  const joinErr = await join(inv, created.user.id)
  if (joinErr) {
    await admin.auth.admin.deleteUser(created.user.id)
    back(token, joinErr)
  }

  const sb = await supabaseServer()
  const { error: signErr } = await sb.auth.signInWithPassword({ email: inv.email, password })
  if (signErr) redirect(`/login?error=${encodeURIComponent(signErr.message.slice(0, 200))}`)
  redirect('/today')
}

// Signed in as someone else: sign them out so they can join with the invited email
export async function signOutAndContinue(fd: FormData) {
  const token = String(fd.get('token'))
  const sb = await supabaseServer()
  await sb.auth.signOut()
  redirect(`/join/${token}`)
}
