import { supabaseAdmin } from '@/lib/supabase/admin'
import { locationLabel } from '@/lib/names'
import { hashToken } from '@/lib/links'
import { assessmentSummary, LEVELS, STATUS_LABEL, type Criterion, type Ratings } from '@/lib/criteria'
import { awaitsReview } from '@/lib/decision'
import { fmt, today } from '@/lib/dates'
import { logEvent } from '@/lib/record'
import type { MatchCard } from '@/lib/match'
import { approveCriteria, decide, requestCriteriaChanges, respondToMatch, submitScorecard } from './actions'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false }, referrer: 'no-referrer' }

const REASONS = ['Not enough relevant experience', 'Compensation mismatch', 'Location or work model', 'Better fit elsewhere', 'Other']
const ICON = { met: '✓', partial: '–', not_met: '✗', unknown: '?' } as const
const one = (x: any) => (Array.isArray(x) ? x[0] : x)

export default async function FeedbackPage({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }>
}) {
  const { token } = await params
  const { error } = await searchParams
  const admin = supabaseAdmin()
  const { data: link } = await admin.from('feedback_links')
    .select('contact_id, contacts(name), agencies(name)')
    .eq('token_hash', hashToken(token)).gt('expires_at', new Date().toISOString()).maybeSingle()

  if (!link) return <div className="mx-auto mt-24 max-w-md p-6 text-center"><h1>Link expired</h1><p className="mt-2 text-muted">Ask your recruiter for a fresh link.</p></div>

  const cid = link.contact_id
  const [{ data: sets }, { data: cards }, { data: subs }, { data: matches }] = await Promise.all([
    admin.from('req_criteria_sets').select('id, version, criteria, reqs!inner(title, hiring_manager_id)')
      .eq('status', 'pending_approval').eq('reqs.hiring_manager_id', cid),
    admin.from('scorecards')
      .select('id, stage_name, req_criteria_sets(criteria), submissions!inner(status, stage_name, candidates(full_name, headline), reqs(title))')
      .eq('contact_id', cid).is('submitted_at', null).eq('submissions.status', 'active'),
    admin.from('submissions')
      .select('id, stage_index, stage_name, introduced_at, submittal_note, resume_path, client_responded_at, client_response, candidates(full_name, headline, metro, city, state, linkedin_url), reqs!inner(title, hiring_manager_id, workflow), submission_assessments(ratings, req_criteria_sets(criteria))')
      .eq('status', 'active').eq('reqs.hiring_manager_id', cid).order('created_at'),
    // Anonymous matches: read ONLY the prepared card. Nothing that identifies the person is ever loaded on this page.
    admin.from('match_suggestions').select('id, alias, card, status, reqs!inner(title, hiring_manager_id, status), candidates!inner(open_to_match)')
      .in('status', ['shared', 'interested']).eq('reqs.hiring_manager_id', cid).eq('reqs.status', 'live').eq('candidates.open_to_match', true).order('shared_at'),
  ])
  const openCards = (cards ?? []).filter((c: any) => c.stage_name === one(c.submissions).stage_name)
  // Candidates at a scorecard stage are handled by their scorecard, not a plain interview/pass
  const inReview = (subs ?? []).filter((s: any) => awaitsReview(s.reqs.workflow, s.stage_index))
  const waiting = inReview.filter((s: any) => !s.client_responded_at)
  const answered = (subs ?? []).filter((s: any) => s.client_responded_at)
  const newMatches = (matches ?? []).filter((m: any) => m.status === 'shared')
  const wanted = (matches ?? []).filter((m: any) => m.status === 'interested')
  const total = (sets?.length ?? 0) + openCards.length + waiting.length
  await Promise.all(waiting.map((s: any) => logEvent(s.id, 'client_opened', { contactId: cid })))
  const contact = one(link.contacts) as any

  return (
    <div className="mx-auto max-w-md space-y-6 p-5">
      <div><p className="text-sm text-muted">Hi {contact.name.split(' ')[0]},</p>
        <h1 className="mt-1 text-3xl">{total ? `${total} thing${total > 1 ? 's' : ''} for you` : 'All caught up'}</h1>
        <p className="mt-1 text-sm text-muted">No login needed. Each takes about a minute.</p></div>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-bad">{error}</p>}

      {newMatches.length > 0 && (
        <nav className="flex gap-2 text-sm">
          <a href="#submitted" className="btn">Submitted to you {waiting.length + openCards.length}</a>
          <a href="#matches" className="btn">Suggested matches {newMatches.length}</a>
        </nav>
      )}

      {sets?.map((s: any) => {
        const criteria: Criterion[] = s.criteria
        return (
          <div key={s.id} className="card space-y-4 p-5">
            <div><div className="label">Approve the criteria</div>
              <div className="text-lg font-medium">{one(s.reqs).title}</div>
              <p className="mt-1 text-sm text-muted">Candidates will be rated against these, and your scorecard uses the same list. Once you approve, they're locked so every candidate is judged the same way.</p></div>
            <ul className="space-y-3">
              {criteria.map((c) => (
                <li key={c.id}><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{c.name}</span>
                  <span className="chip">{c.kind === 'must' ? 'Must-have' : 'Nice-to-have'}</span><span className="chip">Weight {c.weight}</span></div>
                  <p className="text-sm text-muted">{c.definition}</p></li>
              ))}
            </ul>
            <form action={approveCriteria}><input type="hidden" name="token" value={token} /><input type="hidden" name="set_id" value={s.id} />
              <button className="btn-dark w-full justify-center py-3">Approve</button></form>
            <form action={requestCriteriaChanges} className="space-y-2"><input type="hidden" name="token" value={token} /><input type="hidden" name="set_id" value={s.id} />
              <textarea name="comment" rows={2} placeholder="Something missing or off? Tell your recruiter what to change." className="input" />
              <button className="btn w-full justify-center">Request changes</button></form>
          </div>
        )
      })}

      <section id="submitted" className="space-y-4">
      {(openCards.length > 0 || waiting.length > 0 || answered.length > 0) && (
        <div><h2 className="font-serif text-2xl">Submitted by your recruiting team</h2>
          <p className="text-sm text-muted">These people agreed to be introduced to you for this role.</p></div>
      )}
      {openCards.map((k: any) => {
        const sub = one(k.submissions), cand = one(sub.candidates), criteria: Criterion[] = one(k.req_criteria_sets).criteria
        return (
          <form key={k.id} action={submitScorecard} className="card space-y-4 p-5">
            <input type="hidden" name="token" value={token} /><input type="hidden" name="scorecard_id" value={k.id} />
            <div><div className="label">Scorecard · {k.stage_name}</div>
              <div className="text-lg font-medium">{cand.full_name}</div>
              <div className="text-sm text-muted">{one(sub.reqs).title}</div></div>
            {criteria.map((c) => (
              <fieldset key={c.id} className="space-y-1">
                <legend className="text-sm font-medium">{c.name}</legend>
                <p className="text-xs text-muted">{c.definition}</p>
                <div className="grid grid-cols-4 gap-1 pt-1">
                  {LEVELS.map((l, i) => (
                    <label key={l} className="cursor-pointer rounded-lg border border-line px-1 py-2 text-center text-xs has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white">
                      <input type="radio" name={`level_${c.id}`} value={i} className="sr-only" />{l}</label>
                  ))}
                </div>
              </fieldset>
            ))}
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">What should happen next?</legend>
              <div className="grid grid-cols-3 gap-1 pt-1">
                {[['advance', 'Move forward'], ['another_round', 'One more conversation'], ['pass', 'Pass']].map(([v, l]) => (
                  <label key={v} className="cursor-pointer rounded-lg border border-line px-1 py-2 text-center text-xs has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white">
                    <input type="radio" name="recommendation" value={v} className="sr-only" />{l}</label>
                ))}
              </div>
            </fieldset>
            <input name="comment" placeholder="One line for your recruiter (optional)" className="input" />
            <button className="btn-dark w-full justify-center py-3">Submit scorecard</button>
          </form>
        )
      })}

      {waiting.map((s: any) => {
        const a = one(s.submission_assessments)
        const criteria: Criterion[] = a ? one(a.req_criteria_sets).criteria : []
        const ratings: Ratings = a?.ratings ?? {}
        const sum = assessmentSummary(criteria, ratings)
        const cand = one(s.candidates)
        return (
          <div key={s.id} className="card space-y-4 p-5">
            <div><span className="chip mb-2 bg-blue-50 text-blue-900">Submitted {fmt(s.introduced_at)}</span>
              <div className="text-lg font-medium">{cand.full_name}</div>
              <div className="text-sm text-muted">{[cand.headline, locationLabel(cand)].filter(Boolean).join(' · ')}</div>
              <div className="mt-1 text-sm">For {one(s.reqs).title}</div>
              <div className="mt-2 flex gap-2">
                {s.resume_path && <a className="btn" href={`/f/${token}/resume/${s.id}`} target="_blank" rel="noreferrer">Open resume</a>}
                {cand.linkedin_url && <a className="btn" href={cand.linkedin_url} target="_blank" rel="noreferrer">LinkedIn</a>}
              </div></div>
            {s.submittal_note && <div className="rounded-lg bg-stone-50 p-3 text-sm"><div className="label">From your recruiter</div><p className="whitespace-pre-wrap">{s.submittal_note}</p></div>}
            {criteria.length > 0 && (
              <div>
                <div className="label flex! justify-between"><span>Your must-haves</span><span>{sum.met} of {sum.mustTotal} met</span></div>
                <ul className="space-y-2 text-sm">
                  {criteria.filter((c) => c.kind === 'must').map((c) => {
                    const r = ratings[c.id]
                    return <li key={c.id}><span className="mr-2 font-semibold">{ICON[r?.status ?? 'unknown']}</span>{c.name}
                      <div className="ml-5 text-xs text-muted">{STATUS_LABEL[r?.status ?? 'unknown']}{r?.evidence ? ` · ${r.evidence}` : ''}</div></li>
                  })}
                </ul>
              </div>
            )}
            <form action={decide} className="space-y-3">
              <input type="hidden" name="token" value={token} /><input type="hidden" name="submission_id" value={s.id} />
              <input name="comment" aria-label="Comment for your recruiter" placeholder="Comment for your recruiter (optional)" className="input" />
              <button name="decision" value="interview" className="btn-dark w-full justify-center py-3">Interview</button>
              <div className="flex gap-2">
                <select name="reason" aria-label="Reason for passing" className="input">{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                <button name="decision" value="pass" className="btn py-3">Pass</button>
              </div>
              <p className="text-xs text-muted">Passing sends your feedback to your recruiter, who takes it from there. The candidate is not contacted automatically.</p>
            </form>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Already in your system?</summary>
              <form action={decide} className="mt-3 space-y-2">
                <input type="hidden" name="token" value={token} /><input type="hidden" name="submission_id" value={s.id} />
                <label className="label" htmlFor={`d${s.id}`}>When did you first have them?</label>
                <input id={`d${s.id}`} name="claimed_on" type="date" max={today()} className="input" />
                <input name="claimed_source" aria-label="Where they came from" placeholder="How, e.g. applied on our site" className="input" />
                <button name="decision" value="already_known" className="btn w-full justify-center">Tell your recruiter</button>
              </form>
            </details>
          </div>
        )
      })}
      {answered.map((s: any) => (
        <div key={s.id} className="card p-4 text-sm opacity-80">
          <div className="font-medium">{one(s.candidates).full_name} <span className="font-normal text-muted">· {one(s.reqs).title}</span></div>
          <p className="mt-1 text-muted">Your answer: {s.client_response} Your recruiter has it and will follow up.</p>
        </div>
      ))}
      </section>

      {(newMatches.length > 0 || wanted.length > 0) && (
        <section id="matches" className="space-y-4">
          <div><h2 className="font-serif text-2xl">Suggested matches</h2>
            <p className="text-sm text-muted">These people look like a fit but have not been submitted. Profiles are anonymous. If you're interested, your recruiter will ask them first.</p></div>
          {newMatches.map((m: any) => {
            const c = m.card as MatchCard
            return (
              <div key={m.id} className="card space-y-3 border-dashed p-5">
                <div><span className="chip mb-2">Anonymous · {m.alias}</span>
                  <div className="text-lg font-medium">{c.title}</div>
                  <div className="text-sm text-muted">{[c.experience, c.region].filter(Boolean).join(' · ')}</div>
                  <div className="mt-1 text-sm">For {one(m.reqs).title}</div></div>
                {c.summary && <p className="whitespace-pre-wrap text-sm">{c.summary}</p>}
                {c.skills?.length > 0 && <div className="flex flex-wrap gap-1.5">{c.skills.map((k) => <span key={k} className="chip">{k}</span>)}</div>}
                {c.notice && <p className="text-xs text-muted">Available: {c.notice.toLowerCase()}</p>}
                <form action={respondToMatch} className="space-y-2">
                  <input type="hidden" name="token" value={token} /><input type="hidden" name="match_id" value={m.id} />
                  <input name="note" aria-label="Note for your recruiter" placeholder="Anything you'd want to know? (optional)" className="input" />
                  <div className="flex gap-2">
                    <button name="answer" value="interested" className="btn-dark flex-1 justify-center py-3">I'm interested</button>
                    <button name="answer" value="not_interested" className="btn py-3">Not a fit</button>
                  </div>
                </form>
              </div>
            )
          })}
          {wanted.map((m: any) => (
            <div key={m.id} className="card p-4 text-sm opacity-80"><span className="font-medium">{m.alias}</span> · {(m.card as MatchCard).title}
              <p className="mt-1 text-muted">You're interested. Your recruiter is checking with them.</p></div>
          ))}
        </section>
      )}
      <p className="text-center text-xs text-muted">This private link was sent to {contact.name}. Candidates shown here, named or anonymous, are introduced under your agreement with {(one(link.agencies) as any).name}.</p>
    </div>
  )
}
