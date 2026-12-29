import { describe, it, expect } from 'vitest'
import { buildCard, experienceBand, identityLeaks, sameCompany, scoreMatch, suggestMatches } from '../match'
import { compareClaim } from '../timeline'
import { clientLabel } from '../access'

const c = {
  id: '1', full_name: 'Priya Raman', first_name: 'Priya', last_name: 'Raman', email: 'p@x.com', state: 'IL', current_title: 'Staff Data Engineer',
  current_employer: 'Acme Health, Inc.', years_experience: 8, skills: ['Spark', 'Java', 'R'], target_titles: [], notice_period: '2w', prefs: {},
}
const req = { title: 'Senior Data Engineer', must_haves: ['Spark at scale', 'JavaScript'], pay_max: 200000, work_model: 'hybrid', client: 'Northwind' }

describe('scoreMatch', () => {
  it('matches whole words only: Java is not JavaScript', () => expect(scoreMatch(c, req).matched).toEqual(['Spark at scale']))
  it('compares titles without seniority', () => expect(scoreMatch(c, req).titleFit).toBe(true))
})
describe('suggestMatches', () => {
  it('suggests a fit', () => expect(suggestMatches([c], req, new Set())).toHaveLength(1))
  it('never suggests someone to their own employer', () => expect(suggestMatches([c], { ...req, client: 'Acme Health' }, new Set())).toEqual([]))
  it('leaves out people who are already known', () => expect(suggestMatches([c], req, new Set(['1']))).toEqual([]))
  it('respects the salary floor', () => expect(suggestMatches([{ ...c, prefs: { comp_floor: 250000 } }], req, new Set())).toEqual([]))
  it('leaves out people with nothing in common', () => expect(suggestMatches([{ ...c, skills: [], current_title: 'Chef' }], req, new Set())).toEqual([]))
})
describe('sameCompany', () => {
  it('ignores Inc and punctuation', () => expect(sameCompany('Acme Health, Inc.', 'acme health')).toBe(true))
  it('two blanks are not the same company', () => expect(sameCompany(null, '')).toBe(false))
})
describe('buildCard', () => {
  it('holds only general facts', () => {
    const card = buildCard(c, { title: 'Data engineer', skills: ['Spark'], summary: '' })
    expect(card).toEqual({ title: 'Data engineer', experience: '6 to 9 years', region: 'Illinois', skills: ['Spark'], notice: '2 weeks', summary: null })
    expect(JSON.stringify(card)).not.toMatch(/Priya|Raman|Acme|p@x/)
  })
  it('experience is a range', () => { expect(experienceBand(0)).toBe('Up to 2 years'); expect(experienceBand(null)).toBeNull(); expect(experienceBand(22)).toBe('15+ years') })
})
describe('identityLeaks', () => {
  it('passes a clean profile', () => expect(identityLeaks(['Data engineer', 'Moved 40 pipelines to Snowflake in 2024'], c)).toEqual([]))
  it.each([['Priya built it'], ['Led data at Acme Health, Inc'], ['mail p@x.com'], ['see linkedin.com/in/pr'], ['call (312) 555-0100']])('blocks %s', (t) =>
    expect(identityLeaks([t], c).length).toBeGreaterThan(0))
})
describe('compareClaim', () => {
  it('client first', () => expect(compareClaim('2026-12-20T18:00:00Z', '2026-12-01')).toContain('is before our introduction'))
  it('us first', () => expect(compareClaim('2026-12-20T18:00:00Z', '2026-12-22')).toContain("is before the client's date"))
  it('uses the Chicago date for a late evening submittal', () => expect(compareClaim('2026-12-21T03:00:00Z', '2026-12-20')).toContain('same day'))
  it('no date', () => expect(compareClaim('2026-12-20T18:00:00Z', null)).toContain('no date'))
})
describe('clientLabel', () => {
  it('hides the company on confidential searches', () => expect(clientLabel({ confidential: true, clients: { name: 'Cobalt' } })).toBe('our client'))
  it('names it otherwise', () => expect(clientLabel({ confidential: false, clients: { name: 'Cobalt' } })).toBe('Cobalt'))
})
