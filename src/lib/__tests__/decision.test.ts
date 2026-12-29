import { describe, it, expect } from 'vitest'
import { awaitsReview, nextStage } from '../decision'
import { applyRecommendation } from '../apply-decision'
import { DEFAULT_STAGES } from '../workflow'

describe('nextStage', () => {
  it('advance moves to the next stage', () => expect(nextStage('advance', 1, DEFAULT_STAGES)).toBe(2))
  it('advance never goes past the last stage', () => expect(nextStage('advance', 4, DEFAULT_STAGES)).toBe(4))
  it('interview from Submitted goes to the interview, not to Client review', () => expect(nextStage('advance', 0, DEFAULT_STAGES)).toBe(2))
  it('a pass or another round moves nobody: the recruiter decides', () => {
    expect(nextStage('pass', 1, DEFAULT_STAGES)).toBe(1)
    expect(nextStage('another_round', 3, DEFAULT_STAGES)).toBe(3)
  })
  it('works without a client review stage', () => expect(nextStage('advance', 0, [{ name: 'A' }, { name: 'B' }])).toBe(1))
})

describe('awaitsReview (what the hiring manager can answer)', () => {
  it('shows a candidate as soon as they are submitted', () => expect(awaitsReview(DEFAULT_STAGES, 0)).toBe(true))
  it('and during client review', () => expect(awaitsReview(DEFAULT_STAGES, 1)).toBe(true))
  it('interviews use the scorecard instead', () => expect(awaitsReview(DEFAULT_STAGES, 2)).toBe(false))
  it('offers are not theirs to answer here', () => expect(awaitsReview(DEFAULT_STAGES, 4)).toBe(false))
})

function fakeDb() {
  const updates: any[] = []
  return { updates, from: () => ({ update: (p: any) => ({ eq: () => { updates.push(p); return Promise.resolve({}) } }) }) }
}
describe('applyRecommendation', () => {
  it('advance moves the candidate and gives the recruiter a task', async () => {
    const db = fakeDb()
    await applyRecommendation(db as never, { id: 's', stage_index: 1 }, DEFAULT_STAGES, 'advance')
    expect(db.updates).toHaveLength(1)
    expect(db.updates[0]).toMatchObject({ stage_index: 2, stage_name: 'Interview 1' })
    expect(db.updates[0].next_touch_note).toContain('schedule')
  })
  it('a pass changes nothing on the submission', async () => {
    const db = fakeDb()
    await applyRecommendation(db as never, { id: 's', stage_index: 1 }, DEFAULT_STAGES, 'pass')
    expect(db.updates).toEqual([])
  })
})
