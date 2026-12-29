'use server'
import { redirect } from 'next/navigation'
import { supabaseServer } from '@/lib/supabase/server'

// Signs out this browser only. Other devices stay signed in.
export async function signOut() {
  const sb = await supabaseServer()
  await sb.auth.signOut({ scope: 'local' })
  redirect('/login')
}
