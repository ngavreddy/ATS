import 'server-only'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { hashToken } from '@/lib/links'
import type { Role } from '@/lib/team'

export type Invitation = {
  id: string
  agency_id: string
  email: string
  role: Role
  expires_at: string
  accepted_at: string | null
  revoked_at: string | null
  agencies: { name: string } | null
}

// Looks up an invitation by the secret in its link. The link is the only way in, so the lookup uses the server's key.
export async function loadInvitation(token: string): Promise<Invitation | null> {
  const { data } = await supabaseAdmin()
    .from('invitations')
    .select('id, agency_id, email, role, expires_at, accepted_at, revoked_at, agencies(name)')
    .eq('token_hash', hashToken(token))
    .maybeSingle()
  return data ?? null
}
