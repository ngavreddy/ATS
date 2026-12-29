import Link from 'next/link'
import { notFound } from 'next/navigation'
import { supabaseServer } from '@/lib/supabase/server'
import { TZ } from '@/lib/dates'
import { compareClaim, EVENT_LABEL } from '@/lib/timeline'

const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'long' })
const pretty = (k: string) => k.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())

export default async function SubmittalRecord({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sb = await supabaseServer()
  const [{ data: s }, { data: events }, { data: claims }, { data: people }] = await Promise.all([
    sb.from('submissions').select('id, introduced_at, candidate_consent_at, submitted_by, resume_filename, submittal_note, candidates(id, full_name), reqs(id, title, clients(name))').eq('id', id).maybeSingle(),
    sb.from('submission_events').select('id, kind, detail, created_at, actor_type, actor_user_id, contacts:actor_contact_id(name)').eq('submission_id', id).order('created_at'),
    sb.from('feedback').select('id, claimed_on, claimed_source').eq('submission_id', id).eq('decision', 'already_known'),
    sb.rpc('agency_people'),
  ])
  if (!s) notFound()
  const email = (u: string | null) => people?.find((p: any) => p.user_id === u)?.email
  const who = (e: any) => e.contacts?.name ?? email(e.actor_user_id) ?? (e.actor_type === 'backfill' ? 'Added by an update' : 'System')

  return (
    <div className="max-w-3xl space-y-6">
      <div><Link href={`/reqs/${s.reqs.id}`} className="text-sm text-muted">{s.reqs.title} /</Link>
        <h1>Submittal record</h1>
        <p className="mt-1 text-muted"><Link href={`/candidates/${s.candidates.id}`} className="underline">{s.candidates.full_name}</Link> to {s.reqs.clients.name}</p></div>

      <dl className="card grid grid-cols-2 gap-4 p-5 text-sm">
        <div><dt className="text-muted">Introduced</dt><dd className="font-medium">{stamp(s.introduced_at)}</dd></div>
        <div><dt className="text-muted">Candidate consent confirmed</dt><dd>{stamp(s.candidate_consent_at)}</dd></div>
        <div><dt className="text-muted">Submitted by</dt><dd>{email(s.submitted_by) ?? 'Not recorded'}</dd></div>
        <div><dt className="text-muted">Resume sent</dt><dd>{s.resume_filename ?? 'None on file'}</dd></div>
        {s.submittal_note && <div className="col-span-2"><dt className="text-muted">Note to hiring manager</dt><dd className="whitespace-pre-wrap">{s.submittal_note}</dd></div>}
      </dl>

      {claims?.map((c: any) => (
        <div key={c.id} className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          <div className="font-medium">The client says this person was already in their system{c.claimed_source ? ` (${c.claimed_source})` : ''}</div>
          <p className="mt-1">{compareClaim(s.introduced_at, c.claimed_on)}</p></div>
      ))}

      <ol className="card divide-y divide-line">
        {events?.map((e: any) => (
          <li key={e.id} className="p-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{EVENT_LABEL[e.kind] ?? pretty(e.kind)}</span><time dateTime={e.created_at} className="font-mono text-xs text-muted">{stamp(e.created_at)}</time></div>
            <div className="text-xs text-muted">{who(e)}</div>
            {e.detail && <div className="mt-1 text-xs text-muted">{Object.entries(e.detail).filter(([k, v]) => v !== null && k !== 'resume_path').map(([k, v]) => `${pretty(k)}: ${/_at$/.test(k) ? stamp(String(v)) : v}`).join(' · ')}</div>}
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted">The database sets every time on this page, and entries cannot be edited or deleted. &ldquo;Opened&rdquo; can be triggered by a client&apos;s email security scanner, so treat it as supporting evidence only.</p>
    </div>
  )
}
