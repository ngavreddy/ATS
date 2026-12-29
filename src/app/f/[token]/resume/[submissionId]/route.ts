import { supabaseAdmin } from '@/lib/supabase/admin'
import { hashToken } from '@/lib/links'
import { logEvent } from '@/lib/record'

// Opens the exact resume that was submitted. Only for a candidate submitted to this hiring manager, never for an anonymous match.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string; submissionId: string }> }) {
  const { token, submissionId } = await params
  const gone = () => new Response('This resume is not available. Ask your recruiter for a fresh link.', { status: 404 })
  if (!/^[0-9a-f-]{36}$/.test(submissionId)) return gone()
  const admin = supabaseAdmin()
  const { data: link } = await admin.from('feedback_links').select('contact_id')
    .eq('token_hash', hashToken(token)).gt('expires_at', new Date().toISOString()).maybeSingle()
  if (!link) return gone()
  const { data: sub } = await admin.from('submissions').select('id, resume_path, reqs!inner(hiring_manager_id)')
    .eq('id', submissionId).eq('status', 'active').eq('reqs.hiring_manager_id', link.contact_id).maybeSingle()
  if (!sub?.resume_path) return gone()
  const { data } = await admin.storage.from('resumes').createSignedUrl(sub.resume_path, 60)
  if (!data?.signedUrl) return gone()
  await logEvent(sub.id, 'resume_opened', { contactId: link.contact_id })
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
}
