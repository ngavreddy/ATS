import 'server-only'
import { supabaseAdmin } from './supabase/admin'

// Adds to the permanent submittal record. The database sets the time and never allows a change.
export async function logEvent(submissionId: string, kind: string, opts: { detail?: Record<string, unknown>; contactId?: string; userId?: string } = {}) {
  const { error } = await supabaseAdmin().rpc('log_submission_event', {
    p_submission: submissionId, p_kind: kind, p_detail: opts.detail ?? null, p_contact: opts.contactId ?? null, p_user: opts.userId ?? null,
  })
  if (error) console.error(`could not log ${kind}`, error.message)
}
