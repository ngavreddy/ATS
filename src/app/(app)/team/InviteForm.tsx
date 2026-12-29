'use client'
import { useActionState, useEffect, useState } from 'react'
import { inviteMember } from './actions'
import { one, type FormState } from '@/lib/form-state'

export default function InviteForm({ canInviteAdmin }: { canInviteAdmin: boolean }) {
  const [state, formAction, pending] = useActionState(inviteMember, {} as FormState)
  const [origin, setOrigin] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => setOrigin(window.location.origin), [])
  const v = state.values ?? {}
  const link = state.linkHref ? `${origin}${state.linkHref}` : ''

  return (
    <div className="card space-y-4 p-5">
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted">Invite someone</h2>
      <form action={formAction}>
        <div key={state.nonce ?? 0} className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Email</label>
            <input name="email" type="email" required defaultValue={one(v.email)} className="input" />
          </div>
          <div>
            <label className="label">Role</label>
            <select name="role" defaultValue={one(v.role) || 'recruiter'} className="input">
              <option value="recruiter">Recruiter</option>
              {canInviteAdmin && <option value="admin">Admin</option>}
            </select>
          </div>
          <button className="btn-dark" disabled={pending}>{pending ? 'Creating…' : 'Create invite link'}</button>
        </div>
      </form>

      {state.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-bad">{state.error}</p>}

      {state.linkHref && (
        <div className="space-y-2 rounded-lg bg-stone-50 p-3 text-sm">
          <p>{state.linkText}</p>
          <div className="flex gap-2">
            <input readOnly value={link} className="input flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className="btn"
              onClick={() => { navigator.clipboard?.writeText(link); setCopied(true) }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-muted">The link works once and expires in 14 days. Only share it with the person you invited. Trying it yourself? Open it in a private window, because joining replaces the account signed in here.</p>
        </div>
      )}
    </div>
  )
}
