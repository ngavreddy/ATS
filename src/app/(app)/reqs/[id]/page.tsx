import Link from 'next/link'
import { supabaseServer } from '@/lib/supabase/server'
import { addToReqTeam, advanceSubmission, closeOne, emailHiringManager, publishReq, recordPlacement, removeFromReqTeam } from '../actions'
import { awaitsReview, reviewStage } from '@/lib/decision'
import { scorecardSummary, type Criterion } from '@/lib/criteria'

export default async function ReqDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }>
}) {
  const { id } = await params
  const { error } = await searchParams
  const sb = await supabaseServer()
  const { data: r } = await sb.from('reqs').select('*, clients(name), contacts:hiring_manager_id(name)').eq('id', id).single()
  const { data: subs } = await sb.from('submissions')
    .select('id, stage_index, stage_name, status, outcome, client_responded_at, client_response, candidates(id, full_name, headline)')
    .eq('req_id', id).order('created_at')
  const last = r.workflow.length - 1

  const { data: sets } = await sb.from('req_criteria_sets').select('version, status').eq('req_id', id).order('version', { ascending: false })
  const approvedSet = sets?.find((x: any) => x.status === 'approved')
  const openSet = sets?.find((x: any) => ['draft', 'pending_approval', 'changes_requested'].includes(x.status))
  const { data: cards } = await sb.from('scorecards')
    .select('submission_id, stage_name, recommendation, submitted_at, ratings, req_criteria_sets(criteria)')
    .in('submission_id', (subs ?? []).map((x: any) => x.id).concat(['00000000-0000-0000-0000-000000000000']))
  const { data: matches } = await sb.from('match_suggestions').select('status').eq('req_id', id)
  const matchCount = (st: string) => matches?.filter((m: any) => m.status === st).length ?? 0
  const { data: { user } } = await sb.auth.getUser()
  const { data: people } = r.confidential ? await sb.rpc('agency_people') : { data: [] }
  const { data: team } = r.confidential ? await sb.from('req_team').select('user_id').eq('req_id', id) : { data: [] }
  const onTeam = new Set<string>((team ?? []).map((t: any) => t.user_id))
  const always = (p: any) => p.role !== 'recruiter' || p.user_id === r.owner_id
  const REC: Record<string, string> = { advance: 'Move forward', another_round: 'One more conversation', pass: 'Pass' }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1>{r.title} <span className="chip align-middle text-sm">{r.status}</span>{r.confidential && <span className="chip ml-2 align-middle text-sm text-bad">Confidential</span>}</h1>
          <p className="mt-1 text-muted">{r.clients.name} · {r.contacts?.name} · {r.pay_min ? `$${r.pay_min / 1000}–${r.pay_max / 1000}k` : 'No pay range yet'}</p>
        </div>
        <div className="flex gap-2">
          {['draft', 'live', 'on_hold'].includes(r.status) && <Link href={`/reqs/${id}/edit`} className="btn">Edit</Link>}
          {r.status === 'draft' && <form action={publishReq.bind(null, id)}><button className="btn-dark">Publish</button></form>}
          {r.status !== 'closed' && r.status !== 'draft' && <Link href={`/reqs/${id}/close`} className="btn">Close req</Link>}
        </div>
      </div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-bad">{error}</p>}

      <div className={`card flex items-center justify-between p-4 text-sm ${approvedSet ? '' : 'border-amber-300'}`}>
        <div>
          <span className="font-medium">Evaluation criteria: </span>
          {approvedSet ? `approved (version ${approvedSet.version})` : openSet ? { draft: 'draft, not sent yet', pending_approval: 'waiting on the hiring manager', changes_requested: 'changes requested' }[openSet.status as string] : 'not started'}
          {openSet && approvedSet && <span className="text-muted"> · version {openSet.version} in progress</span>}
          {!approvedSet && <div className="text-xs text-warn">Candidates cannot be submitted until the criteria are approved, by the hiring manager or by you.</div>}
        </div>
        <Link href={`/reqs/${id}/criteria`} className="btn">{approvedSet || openSet ? 'View criteria' : 'Set up criteria'}</Link>
      </div>

      <div className="card flex items-center justify-between p-4 text-sm">
        <div><span className="font-medium">Anonymous matches: </span>{matchCount('shared')} with the hiring manager, {matchCount('interested')} they want to meet
          <div className="text-xs text-muted">Suggested people the hiring manager can react to without seeing who they are.</div></div>
        <Link href={`/reqs/${id}/matches`} className={matchCount('interested') ? 'btn-dark' : 'btn'}>{matchCount('interested') ? 'Follow up' : 'Find matches'}</Link>
      </div>

      {r.confidential && (
        <div className="card space-y-3 p-4 text-sm">
          <div><span className="font-medium">Who can see this req</span>
            <p className="text-xs text-muted">Agency owners and admins always can. Add anyone else who is working on it.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            {people?.filter((p: any) => always(p)).map((p: any) => <span key={p.user_id} className="chip">{p.email}</span>)}
            {people?.filter((p: any) => !always(p) && onTeam.has(p.user_id)).map((p: any) => (
              <form key={p.user_id} action={removeFromReqTeam.bind(null, id, p.user_id)}><span className="chip">{p.email}{p.user_id !== user?.id && <button className="ml-2 cursor-pointer text-bad" aria-label={`Remove ${p.email}`}>×</button>}</span></form>
            ))}
          </div>
          {people?.some((p: any) => !always(p) && !onTeam.has(p.user_id)) && (
            <form action={addToReqTeam.bind(null, id)} className="flex gap-2">
              <select name="user_id" aria-label="Teammate" className="input max-w-xs">{people.filter((p: any) => !always(p) && !onTeam.has(p.user_id)).map((p: any) => <option key={p.user_id} value={p.user_id}>{p.email}</option>)}</select>
              <button className="btn">Add</button></form>
          )}
        </div>
      )}

      <div className="card divide-y divide-line">
        {subs?.length === 0 && <p className="p-4 text-sm text-muted">No submissions yet. Submit candidates from their profile.</p>}
        {subs?.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-4 p-4">
            <div>
              <Link href={`/candidates/${s.candidates.id}`} className="font-medium">{s.candidates.full_name}</Link>
              <div className="text-sm text-muted">{s.candidates.headline}</div>
              <div className="mt-2 flex gap-1">
                {r.workflow.map((st: any, i: number) => (
                  <span key={i} className={`h-1 w-12 rounded ${i <= s.stage_index ? 'bg-ink' : 'bg-stone-200'}`} title={st.name} />
                ))}
              </div>
              <div className="mt-1 text-xs">{s.status === 'closed' ? `Closed · ${s.outcome}` : s.stage_name} · <Link href={`/submissions/${s.id}`} className="underline">Submittal record</Link></div>
              {s.client_responded_at && <div className="mt-2 rounded-lg bg-amber-50 p-2 text-sm"><span className="font-medium">Hiring manager feedback:</span> {s.client_response}<div className="text-xs text-muted">Your call. Nothing has been sent to the candidate.</div></div>}
              {cards?.filter((k: any) => k.submission_id === s.id).map((k: any) => {
                const sum = scorecardSummary((k.req_criteria_sets?.criteria ?? []) as Criterion[], k.ratings ?? {})
                return <div key={k.stage_name} className="mt-1 text-xs text-muted">
                  Scorecard · {k.stage_name}: {k.submitted_at ? `${sum.pct}% · ${REC[k.recommendation]}${sum.mustGaps.length ? ` · no evidence on: ${sum.mustGaps.join(', ')}` : ''}` : 'waiting on hiring manager'}</div>
              })}
            </div>
            {s.status === 'active' && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {r.hiring_manager_id && awaitsReview(r.workflow, s.stage_index) && (s.client_responded_at || s.stage_index < reviewStage(r.workflow)) && (
                  <form action={emailHiringManager.bind(null, s.id, !!s.client_responded_at)}><button className="btn">{s.client_responded_at ? 'Ask them to look again' : 'Email hiring manager'}</button></form>
                )}
                {s.stage_index === last ? (
                  <form action={recordPlacement} className="flex items-center gap-2">
                    <input type="hidden" name="submission_id" value={s.id} />
                    <input name="salary" type="number" placeholder="Base salary" required className="input w-32" />
                    <input name="start_date" type="date" required className="input w-40" />
                    <button className="btn-dark">Record placement</button>
                  </form>
                ) : (
                  <form action={advanceSubmission.bind(null, s.id)}><button className="btn-dark">{s.client_responded_at ? 'Move forward anyway' : 'Advance'}</button></form>
                )}
                <form action={closeOne.bind(null, s.id)}><button className="btn">Send disposition &amp; close</button></form>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
