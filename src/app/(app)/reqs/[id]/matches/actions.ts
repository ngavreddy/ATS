'use server'
import { randomInt } from 'crypto'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { supabaseServer } from '@/lib/supabase/server'
import { failTo } from '@/lib/redirect-error'
import { fit } from '@/lib/filters'
import { parseList, prefsOf } from '@/lib/candidate'
import { buildCard, identityLeaks, sameCompany } from '@/lib/match'
import { sendFeedbackLink } from '@/lib/nudge'

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newAlias = () => 'Candidate ' + Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')

export async function shareMatch(reqId: string, candidateId: string, fd: FormData) {
  const page = `/reqs/${reqId}/matches`
  const sb = await supabaseServer()
  const { data: req } = await sb.from('reqs').select('id, client_id, status, pay_max, work_model, clients(name)').eq('id', reqId).maybeSingle()
  const { data: c } = await sb.from('candidates').select('*').eq('id', candidateId).maybeSingle()
  if (!req || !c) failTo(page, 'That candidate or req could not be found.')

  // Re-check everything server-side. Never trust the form.
  if (req.status !== 'live') failTo(page, 'Publish the req before sharing matches.')
  if (!c.open_to_match) failTo(page, `${c.full_name} has not agreed to be shown anonymously to clients.`)
  if (!fit(prefsOf(c), req).ok) failTo(page, `${c.full_name} no longer fits this req's pay or work model.`)
  if (sameCompany(c.current_employer, req.clients.name)) failTo(page, `${c.full_name} works at ${req.clients.name}.`)
  const { data: known } = await sb.from('submissions').select('id, reqs!inner(client_id)').eq('candidate_id', candidateId).eq('reqs.client_id', req.client_id).limit(1)
  if (known?.length) failTo(page, `${req.clients.name} already knows ${c.full_name} from a submittal, so they can't be shown anonymously.`)

  const title = String(fd.get('title') || '').trim().slice(0, 100)
  if (!title) failTo(page, 'Add a general title.')
  const skills = parseList(String(fd.get('skills') || ''), 8)
  const summary = String(fd.get('summary') || '').trim().slice(0, 600)
  const leaks = identityLeaks([title, ...skills, summary], c)
  if (leaks.length) failTo(page, `Not shared. The profile for ${c.full_name} includes ${leaks.join(', ')}. Take that out and try again.`)

  // The same person keeps one alias per client, and gets a different one at every other client
  const { data: prior } = await sb.from('match_suggestions').select('alias, reqs!inner(client_id)').eq('candidate_id', candidateId).eq('reqs.client_id', req.client_id).limit(1)
  const { data: { user } } = await sb.auth.getUser()
  const { error } = await sb.from('match_suggestions').upsert({
    req_id: reqId, candidate_id: candidateId, alias: prior?.[0]?.alias ?? newAlias(), card: buildCard(c, { title, skills, summary }),
    status: 'shared', shared_by: user?.id, shared_at: new Date().toISOString(), hm_note: null, responded_at: null, responded_by_contact_id: null,
  }, { onConflict: 'req_id,candidate_id' })
  if (error) failTo(page, error.message)
  revalidatePath(page)
  redirect(page)
}

export async function withdrawMatch(reqId: string, matchId: string) {
  const sb = await supabaseServer()
  const { error } = await sb.from('match_suggestions').update({ status: 'withdrawn' }).eq('id', matchId).in('status', ['shared', 'interested'])
  if (error) failTo(`/reqs/${reqId}/matches`, error.message)
  revalidatePath(`/reqs/${reqId}/matches`)
}

export async function emailMatches(reqId: string) {
  const page = `/reqs/${reqId}/matches`
  const sb = await supabaseServer()
  const { data: req } = await sb.from('reqs').select('title, hiring_manager_id').eq('id', reqId).single()
  const { count } = await sb.from('match_suggestions').select('id', { count: 'exact', head: true }).eq('req_id', reqId).eq('status', 'shared')
  if (!req.hiring_manager_id) failTo(page, 'Add a hiring manager to this req first.')
  if (!count) failTo(page, 'Share at least one match first.')
  let ok = false
  try {
    await sendFeedbackLink(sb, req.hiring_manager_id, `${count} possible match${count === 1 ? '' : 'es'} for ${req.title}`,
      `I found ${count === 1 ? 'someone' : `${count} people`} who could fit ${req.title}. The profiles are anonymous for now. Tell me who interests you and I'll check with them.`)
    ok = true
  } catch (e) { console.error(e) }
  if (!ok) failTo(page, 'The email did not go out. Check that the hiring manager has an email address, then try again.')
  redirect(`${page}?sent=1`)
}
