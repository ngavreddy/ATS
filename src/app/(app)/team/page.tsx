import { supabaseServer } from '@/lib/supabase/server'
import { canChangeRole, canManageTeam, canRemove, invitationState, ROLE_LABEL, ROLES, type Role } from '@/lib/team'
import { changeRole, removeMember, revokeInvite } from './actions'
import InviteForm from './InviteForm'

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const sb = await supabaseServer()
  const { data: { user } } = await sb.auth.getUser()
  const { data: m } = await sb.from('members').select('role').eq('user_id', user!.id)
    .order('agency_id').limit(1).maybeSingle()
  const role = (m?.role ?? null) as Role | null
  const canManage = canManageTeam(role)

  const { data: people } = await sb.rpc('agency_people')
  const { data: invites } = canManage
    ? await sb.from('invitations').select('id, email, role, expires_at, accepted_at, revoked_at')
        .is('accepted_at', null).is('revoked_at', null).order('created_at', { ascending: false })
    : { data: [] as never[] }
  const pending = (invites ?? []).filter((i: { expires_at: string; accepted_at: string | null; revoked_at: string | null }) =>
    invitationState(i) !== 'accepted')

  return (
    <div className="space-y-8">
      <div>
        <h1>Team</h1>
        <p className="mt-1 text-sm text-muted">
          {people?.length ?? 0} {(people?.length ?? 0) === 1 ? 'person' : 'people'} on your team
          {canManage && pending.length > 0 && ` · ${pending.length} pending ${pending.length === 1 ? 'invitation' : 'invitations'}`}
        </p>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-bad">{error}</p>}

      {!canManage && (
        <p className="card p-4 text-sm">
          You&apos;re signed in as <span className="font-medium">{user!.email}</span>{role && ` (${ROLE_LABEL[role]})`}.
          Only owners and admins can invite people or change access. To use a different account, sign out at the bottom of the left menu.
        </p>
      )}

      {canManage && <InviteForm canInviteAdmin={role === 'owner'} />}

      <section className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
            <tr><th className="p-3 font-medium">Email</th><th className="p-3 font-medium">Role</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {(people ?? []).map((p: { user_id: string; email: string | null; role: Role }) => {
              const removable = canRemove(role, p.role, p.user_id === user!.id)
              return (
                <tr key={p.user_id} className="border-b border-line last:border-0">
                  <td className="p-3">{p.email ?? 'Unknown'}{p.user_id === user!.id && <span className="ml-2 text-muted">(you)</span>}</td>
                  <td className="p-3">
                    {canChangeRole(role, p.user_id === user!.id) ? (
                      <form key={p.role} action={changeRole} className="flex items-center gap-2">
                        <input type="hidden" name="user_id" value={p.user_id} />
                        <select name="role" defaultValue={p.role} aria-label={`Role for ${p.email}`} className="input w-auto">
                          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </select>
                        <button className="btn">Save</button>
                      </form>
                    ) : ROLE_LABEL[p.role]}
                  </td>
                  <td className="p-3 text-right">
                    {removable && (
                      <form action={removeMember}>
                        <input type="hidden" name="user_id" value={p.user_id} />
                        <button className="btn">Remove</button>
                      </form>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      {canManage && (
        <section className="space-y-3">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted">Pending invitations</h2>
          {pending.length === 0 && <p className="text-sm text-muted">No pending invitations.</p>}
          {pending.map((i: { id: string; email: string; role: Role; expires_at: string; accepted_at: string | null; revoked_at: string | null }) => {
            const status = invitationState(i)
            return (
              <div key={i.id} className="card flex items-center justify-between gap-4 p-4 text-sm">
                <div>
                  <span className="font-medium">{i.email}</span>
                  <span className="ml-2 text-muted">{ROLE_LABEL[i.role]} · {status === 'expired' ? 'Expired' : 'Waiting for them to join'}</span>
                </div>
                <form action={revokeInvite}>
                  <input type="hidden" name="id" value={i.id} />
                  <button className="btn">{status === 'expired' ? 'Remove' : 'Revoke'}</button>
                </form>
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}
