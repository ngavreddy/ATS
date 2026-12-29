import { fit, type Prefs } from './filters'
import { US_STATES } from './us-states'
import { NOTICE_PERIODS } from './candidate'

// Anonymous matches. Two jobs: suggest who fits a req, and build a profile that cannot identify them.
// Like fit(), this never looks at address, ZIP, names or anything that can stand in for a protected class.

export type MatchCandidate = {
  id: string; full_name: string; first_name?: string | null; last_name?: string | null; preferred_name?: string | null
  email?: string | null; phone?: string | null; linkedin_url?: string | null; state?: string | null
  current_title?: string | null; current_employer?: string | null; years_experience?: number | null
  skills?: string[] | null; target_titles?: string[] | null; notice_period?: string | null
}
export type MatchCard = { title: string; experience: string | null; region: string | null; skills: string[]; notice: string | null; summary: string | null }

const norm = (s: string | null | undefined) => ` ${(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()} `
const has = (text: string, phrase: string) => phrase.trim().length > 0 && text.includes(phrase)
const SENIORITY = new Set(['senior', 'staff', 'principal', 'lead', 'junior', 'sr', 'jr', 'of', 'the', 'and', 'i', 'ii', 'iii'])
const titleWords = (s: string) => norm(s).trim().split(' ').filter((w) => w && !SENIORITY.has(w))

export function scoreMatch(c: MatchCandidate, req: { title: string; must_haves: string[] }) {
  const skills = (c.skills ?? []).map(norm)
  const matched = req.must_haves.filter((m) => skills.some((s) => has(norm(m), s)))
  const want = titleWords(req.title)
  const titleFit = want.length > 0 && [c.current_title, ...(c.target_titles ?? [])].some((t) => {
    const got = new Set(titleWords(t ?? ''))
    return want.every((w) => got.has(w))
  })
  return { matched, titleFit, score: matched.length * 2 + (titleFit ? 3 : 0) }
}

export const sameCompany = (a: string | null | undefined, b: string | null | undefined) => {
  const clean = (s: string | null | undefined) => norm(s).replace(/ (inc|llc|ltd|corp|corporation|co|company)(?= )/g, '').trim()
  return clean(a) !== '' && clean(a) === clean(b)
}

export function suggestMatches<T extends MatchCandidate>(
  people: (T & { prefs: Prefs })[],
  req: { title: string; must_haves: string[]; pay_max: number | null; work_model: string | null; client: string },
  skip: Set<string>
) {
  return people
    .filter((c) => !skip.has(c.id) && !sameCompany(c.current_employer, req.client) && fit(c.prefs, req).ok)
    .map((c) => ({ candidate: c, ...scoreMatch(c, req) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
}

export function experienceBand(y: number | null | undefined) {
  if (y === null || y === undefined) return null
  if (y <= 2) return 'Up to 2 years'
  if (y <= 5) return '3 to 5 years'
  if (y <= 9) return '6 to 9 years'
  if (y <= 14) return '10 to 14 years'
  return '15+ years'
}

// State only, never city: title + employer + city is usually enough to find someone
export function buildCard(c: MatchCandidate, edits: { title: string; skills: string[]; summary: string | null }): MatchCard {
  return {
    title: edits.title.trim(), experience: experienceBand(c.years_experience),
    region: US_STATES.find(([k]) => k === c.state)?.[1] ?? null, skills: edits.skills.slice(0, 8),
    notice: NOTICE_PERIODS.find(([k]) => k === c.notice_period)?.[1] ?? null, summary: edits.summary?.trim() || null,
  }
}

// Anything that would give the person away. An empty list means the text is safe to show.
export function identityLeaks(texts: (string | null | undefined)[], c: MatchCandidate): string[] {
  const raw = texts.filter(Boolean).join(' \n ')
  const text = norm(raw)
  const out: string[] = []
  const names = [c.first_name, c.last_name, c.preferred_name, ...(c.full_name ?? '').split(/\s+/)]
  for (const n of new Set(names.map((x) => (x ?? '').trim()).filter((x) => x.length > 1)))
    if (has(text, norm(n))) out.push(`the name "${n}"`)
  if (c.current_employer && has(text, norm(c.current_employer))) out.push(`their employer "${c.current_employer}"`)
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(raw)) out.push('an email address')
  if (/(https?:\/\/|www\.|linkedin\.com|github\.com)/i.test(raw)) out.push('a web link')
  if (/(?:\d[\s().-]*){10,}/.test(raw)) out.push('a phone number')
  return out
}
