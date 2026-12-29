import type { SupabaseClient } from '@supabase/supabase-js'
import { nextStage, type Recommendation } from './decision'

export async function applyRecommendation(
  sb: SupabaseClient,
  sub: { id: string; stage_index: number },
  workflow: { name: string; waits_on?: string | null; scorecard?: boolean }[],
  rec: Recommendation
) {
  const to = nextStage(rec, sub.stage_index, workflow)
  if (to === sub.stage_index) return
  const { error } = await sb.from('submissions').update({
    stage_index: to, stage_name: workflow[to].name,
    next_touch_at: new Date().toISOString(), next_touch_note: `The hiring manager said yes. Now at ${workflow[to].name}: schedule it and tell the candidate.`,
  }).eq('id', sub.id)
  if (error) throw new Error(error.message)
}
