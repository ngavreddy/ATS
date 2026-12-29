import Link from 'next/link'
import { supabaseServer } from '@/lib/supabase/server'
import { loadInvitation } from '@/lib/invitations'
import { invitationState, MIN_PASSWORD_LENGTH, ROLE_LABEL } from '@/lib/team'
import { acceptNew, acceptSignedIn, signOutAndContinue } from './actions'

const Shell = ({ children }: { children: React.ReactNode }) => (
  <div className="mx-auto mt-24 max-w-sm space-y-6">
    <h1>Agency ATS</h1>
    {children}
  </div>
)

export default async function JoinPage({ params, searchParams }: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const { token } = await params
  const { error } = await searchParams
  const inv = await loadInvitation(token)
  if (!inv || invitationState(inv) !== 'pending') {
    return (
      <Shell>
        <p className="card p-6 text-sm">This invitation is no longer valid. Ask the person who invited you for a new link.</p>
      </Shell>
    )
  }

  const sb = await supabaseServer()
  const { data: { user } } = await sb.auth.getUser()
  const agency = inv.agencies?.name ?? 'the team'
  const intro = (
    <p className="text-sm text-muted">
      You've been invited to <span className="font-medium text-ink">{agency}</span> as a {ROLE_LABEL[inv.role]}.
      This invitation is for <span className="font-medium text-ink">{inv.email}</span>.
    </p>
  )
  const err = error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-bad">{error}</p>

  if (user && user.email?.toLowerCase() === inv.email) {
    return (
      <Shell>
        {intro}
        {err}
        <form action={acceptSignedIn} className="card p-6">
          <input type="hidden" name="token" value={token} />
          <button className="btn-dark w-full justify-center">Join {agency}</button>
        </form>
      </Shell>
    )
  }

  if (user) {
    return (
      <Shell>
        {intro}
        <p className="card p-6 text-sm">
          You're signed in as {user.email}. Sign out, then open this link again to join with {inv.email}.
        </p>
        {err}
        <form action={signOutAndContinue} className="card p-6">
          <input type="hidden" name="token" value={token} />
          <button className="btn-dark w-full justify-center">Sign out and continue</button>
        </form>
      </Shell>
    )
  }

  return (
    <Shell>
      {intro}
      {err}
      <form action={acceptNew} className="card space-y-4 p-6">
        <input type="hidden" name="token" value={token} />
        <div>
          <label className="label">Email</label>
          <input value={inv.email} readOnly className="input bg-stone-50" />
        </div>
        <div>
          <label className="label">Choose a password</label>
          <input name="password" type="password" required minLength={MIN_PASSWORD_LENGTH} autoComplete="new-password" className="input" />
          <p className="mt-1 text-xs text-muted">At least {MIN_PASSWORD_LENGTH} characters.</p>
        </div>
        <button className="btn-dark w-full justify-center">Join {agency}</button>
        <p className="text-center text-xs text-muted">
          Already have an account? <Link href="/login" className="underline">Sign in</Link>, then open this link again.
        </p>
      </form>
    </Shell>
  )
}
