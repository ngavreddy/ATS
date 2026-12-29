import Link from 'next/link'
import { supabaseServer } from '@/lib/supabase/server'
import { ROLE_LABEL, type Role } from '@/lib/team'
import { signOut } from './actions'

const nav = [
  ['Today', '/today'], ['Reqs', '/reqs'], ['Candidates', '/candidates'],
  ['Clients', '/clients'], ['Placements', '/placements'], ['Team', '/team'],
]

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await supabaseServer()
  const { data: { user } } = await sb.auth.getUser()
  const { data: m } = user
    ? await sb.from('members').select('role').eq('user_id', user.id).order('agency_id').limit(1).maybeSingle()
    : { data: null }
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-56 shrink-0 flex-col gap-1 border-r border-line p-4">
        <div className="mb-6 px-2 font-serif text-xl">Agency ATS</div>
        {nav.map(([label, href]) => (
          <Link key={href} href={href} className="block rounded-lg px-3 py-2 text-sm hover:bg-white">{label}</Link>
        ))}
        <Link href="/setup" className="mt-auto rounded-lg px-3 py-2 text-xs text-muted hover:bg-white">Setup check</Link>
        {user && (
          <div className="border-t border-line px-3 pt-3 text-xs">
            <div className="truncate font-medium" title={user.email}>{user.email}</div>
            {m?.role && <div className="text-muted">{ROLE_LABEL[m.role as Role]}</div>}
          </div>
        )}
        <form action={signOut}>
          <button className="w-full cursor-pointer rounded-lg px-3 py-2 text-left text-xs text-muted hover:bg-white">Sign out</button>
        </form>
      </aside>
      <main className="min-w-0 flex-1 p-8"><div className="mx-auto max-w-6xl">{children}</div></main>
    </div>
  )
}
