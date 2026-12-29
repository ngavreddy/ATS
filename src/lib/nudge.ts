import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from './supabase/admin'
import { newToken } from './links'
import { sendEmail, esc } from './email'

// The contact is read with the caller's own access. The link itself can only be created by the server,
// so nobody can make one for themselves and answer as the hiring manager.
export async function sendFeedbackLink(sb: SupabaseClient, contactId: string, subject: string, intro: string): Promise<{ email: string }> {
  const { data: c } = await sb.from('contacts').select('id, agency_id, name, email').eq('id', contactId).single()
  if (!c?.email) throw new Error('Hiring manager has no email')
  const { token, hash } = newToken()
  const { error } = await supabaseAdmin().from('feedback_links').insert({
    agency_id: c.agency_id, contact_id: c.id, token_hash: hash,
    expires_at: new Date(Date.now() + 14 * 864e5).toISOString(),
  })
  if (error) throw new Error(`Link could not be created: ${error.message}`)
  const url = `${process.env.APP_URL}/f/${token}`
  await sendEmail(c.email, subject,
    `<p>Hi ${esc(c.name.split(' ')[0])},</p><p>${esc(intro)}</p>
     <p><a href="${url}">Review and respond (no login, about a minute)</a></p>`)
  return { email: c.email }
}
