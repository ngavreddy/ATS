import Link from 'next/link'
import { notFound } from 'next/navigation'
import { supabaseServer } from '@/lib/supabase/server'
import { prefsOf } from '@/lib/candidate'
import { suggestMatches, type MatchCard } from '@/lib/match'
import type { Criterion } from '@/lib/criteria'
import { fmt } from '@/lib/dates'
import { emailMatches, shareMatch, withdrawMatch } from './actions'

const STATUS: Record<string, string> = { shared: 'Waiting on hiring manager', interested: 'Interested', not_interested: 'Not a fit', withdrawn: 'Withdrawn', submitted: 'Submitted' }

export default async function Matches({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; sent?: string }>
}) {
  const { id } = await params
  const { error, sent } = await searchParams
  const sb = await supabaseServer()
  const { data: req } = await sb.from('reqs').select('id, title, status, client_id, must_haves, pay_max, work_model, clients(name), contacts:hiring_manager_id(name)').eq('id', id).maybeSingle()
  if (!req) notFound()
  const [{ data: set }, { data: shared }, { data: known }, { data: people }] = await Promise.all([
    sb.from('req_criteria_sets').select('criteria').eq('req_id', id).eq('status', 'approved').maybeSingle(),
    sb.from('match_suggestions').select('id, candidate_id, alias, card, status, hm_note, shared_at, candidates(full_name)').eq('req_id', id).order('shared_at', { ascending: false }),
    sb.from('submissions').select('candidate_id, reqs!inner(client_id)').eq('reqs.client_id', req.client_id),
    sb.from('candidates').select('id, full_name, first_name, last_name, preferred_name, state, current_title, current_employer, years_experience, skills, target_titles, notice_period, comp_floor, work_models, dealbreakers, prefs')
      .eq('open_to_match', true).order('created_at', { ascending: false }).limit(1000),
  ])
  const musts = [...(req.must_haves ?? []), ...((set?.criteria ?? []) as Criterion[]).filter((c) => c.kind === 'must').map((c) => `${c.name} ${c.definition}`)]
  const skip = new Set<string>([...(known ?? []).map((s: any) => s.candidate_id), ...(shared ?? []).filter((m: any) => m.status !== 'withdrawn').map((m: any) => m.candidate_id)])
  const found = suggestMatches((people ?? []).map((c: any) => ({ ...c, prefs: prefsOf(c) })),
    { title: req.title, must_haves: musts, pay_max: req.pay_max, work_model: req.work_model, client: req.clients.name }, skip).slice(0, 25)
  const hm = req.contacts?.name ?? 'the hiring manager'
  const waiting = shared?.filter((m: any) => m.status === 'shared').length ?? 0

  return (
    <div className="max-w-4xl space-y-6">
      <div><Link href={`/reqs/${id}`} className="text-sm text-muted">{req.title} /</Link>
        <h1>Anonymous matches</h1>
        <p className="mt-1 text-muted">The system suggests who fits. You check each profile before {hm} sees it. They never see a name, employer, city or resume until you submit the person.</p></div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-bad">{error}</p>}
      {sent && <p className="rounded-lg bg-green-50 p-3 text-sm text-ok">Emailed {hm}.</p>}
      {req.status !== 'live' && <p className="rounded-lg bg-amber-50 p-3 text-sm text-warn">Publish this req before sharing matches.</p>}

      {shared && shared.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="font-serif text-2xl">With {hm}</h2>
            {waiting > 0 && <form action={emailMatches.bind(null, id)}><button className="btn-dark">Email {hm} about {waiting}</button></form>}</div>
          <div className="card divide-y divide-line">
            {shared.map((m: any) => (
              <div key={m.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                <div><Link href={`/candidates/${m.candidate_id}`} className="font-medium">{m.candidates.full_name}</Link>
                  <span className="text-muted"> · shown as {m.alias}, {(m.card as MatchCard).title} · {fmt(m.shared_at)}</span>
                  {m.hm_note && <p>They wrote: &ldquo;{m.hm_note}&rdquo;</p>}</div>
                <div className="flex shrink-0 items-center gap-2"><span className={`chip ${m.status === 'interested' ? 'text-ok' : ''}`}>{STATUS[m.status]}</span>
                  {m.status === 'interested' && <Link href={`/candidates/${m.candidate_id}/submit/${id}`} className="btn-dark">Assess &amp; submit</Link>}
                  {['shared', 'interested'].includes(m.status) && <form action={withdrawMatch.bind(null, id, m.id)}><button className="btn">Withdraw</button></form>}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div><h2 className="font-serif text-2xl">Suggested for this req</h2>
          <p className="text-sm text-muted">Only people who agreed to anonymous matching (a tick box on their profile), whose pay and work model fit, and whom {req.clients.name} hasn&apos;t met through you. Ranked by skills and title.</p></div>
        {!found.length && <p className="card p-5 text-sm text-muted">No suggestions. {people?.length ? `${people.length} ${people.length === 1 ? 'person is' : 'people are'} open to matching, but none fit this req.` : 'Nobody has agreed to anonymous matching yet. Ask on your next call, then tick the box on their profile.'}</p>}
        {found.map(({ candidate: c, matched, titleFit }) => (
          <form key={c.id} action={shareMatch.bind(null, id, c.id)} className="card space-y-3 p-5 text-sm">
            <div><Link href={`/candidates/${c.id}`} className="font-medium">{c.full_name}</Link><span className="text-muted"> · {[c.current_title, c.current_employer].filter(Boolean).join(' at ')}</span>
              <p className="text-xs text-muted">Why: {[titleFit && 'title fits', matched.length > 0 && `skills cover ${matched.length} of ${musts.length} must-haves`].filter(Boolean).join(', ')}</p></div>
            <div className="label">What {hm} will see</div>
            <div className="grid gap-3 md:grid-cols-2">
              <div><label className="label" htmlFor={`t${c.id}`}>General title</label><input id={`t${c.id}`} name="title" required defaultValue={c.current_title ?? ''} className="input" /></div>
              <div><label className="label" htmlFor={`s${c.id}`}>Skills (up to 8)</label><input id={`s${c.id}`} name="skills" defaultValue={(c.skills ?? []).slice(0, 8).join(', ')} className="input" /></div>
              <div className="md:col-span-2"><label className="label" htmlFor={`m${c.id}`}>Summary (optional)</label><textarea id={`m${c.id}`} name="summary" rows={2} placeholder="What they've done, in general terms. No product, project or company names." className="input" /></div>
            </div>
            <div className="flex items-center justify-between gap-4"><p className="text-xs text-muted">Names, their current employer, links and contact details are blocked. Check for past employers and unusual titles yourself.</p>
              <button disabled={req.status !== 'live'} className="btn-dark shrink-0">Show anonymously</button></div>
          </form>
        ))}
      </section>
    </div>
  )
}
