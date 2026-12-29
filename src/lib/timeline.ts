import { today } from './dates'

// Plain-English labels for the permanent submittal record
export const EVENT_LABEL: Record<string, string> = {
  submitted: 'Submitted to client', client_notified: 'Hiring manager emailed', notify_failed: 'Email to hiring manager failed',
  client_reminded: 'Reminder emailed', client_opened: 'Hiring manager link opened (first time)', resume_opened: 'Resume opened (first time)',
  hm_interview: 'Hiring manager: wants to interview', hm_pass: 'Hiring manager: passed',
  hm_already_known: 'Hiring manager: already in their system', scorecard: 'Hiring manager: scorecard submitted',
  stage: 'Stage changed', reopened: 'Recruiter asked the hiring manager to look again',
}

// Compares the client's claimed date with ours. It states the facts; the contract decides who owns the candidate.
export function compareClaim(introducedAt: string, claimedOn: string | null) {
  if (!claimedOn) return 'The client gave no date. Ask them for one, and for something that shows it.'
  const ours = today(new Date(introducedAt))     // our calendar date, not UTC's
  if (claimedOn < ours) return `The client's date (${claimedOn}) is before our introduction (${ours}). Ask for something that shows it, then check the contract.`
  if (claimedOn === ours) return `Both dates are the same day (${ours}). Ask the client for the exact time.`
  return `Our introduction (${ours}) is before the client's date (${claimedOn}).`
}
