export type Recommendation = 'advance' | 'another_round' | 'pass'
type StageLike = { name: string; waits_on?: string | null; scorecard?: boolean }

// The stage where the hiring manager first decides on a submitted candidate ("Client review" by default)
export const reviewStage = (workflow: StageLike[]) => workflow.findIndex((s) => s.waits_on === 'client' && !s.scorecard)

// A submitted candidate is the hiring manager's to answer from the moment they are submitted until they are past review.
// Interview stages have a scorecard instead.
export function awaitsReview(workflow: StageLike[], stageIndex: number) {
  const st = workflow[stageIndex]
  if (!st || st.scorecard) return false
  return st.waits_on === 'client' || stageIndex < reviewStage(workflow)
}

// Where a submission goes when the hiring manager answers. Only "advance" moves anyone, and never past the last stage.
// A pass or "one more conversation" is feedback: the candidate stays put and the recruiter decides what happens next.
export function nextStage(rec: Recommendation, stageIndex: number, workflow: StageLike[]) {
  if (rec !== 'advance') return stageIndex
  const from = Math.max(stageIndex, reviewStage(workflow))   // saying "interview" before review was opened also skips past it
  return Math.min(from + 1, workflow.length - 1)
}
