import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/email', async (orig) => ({ ...(await orig<typeof import('@/lib/email')>()), sendEmail: vi.fn() }))
vi.mock('server-only', () => ({}))
const links: any[] = []       // the link is written with the server's own access, not the recruiter's
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: () => ({ from: (table: string) => ({ insert: (row: any) => { links.push({ table, row }); return Promise.resolve({}) } }) }) }))
import { sendEmail } from '@/lib/email'
import { hashToken } from '../links'
import { sendFeedbackLink } from '../nudge'

function fakeDb(contact: any) {
  return {
    from: (table: string) => ({
      select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: contact }) }) }),
      insert: () => { throw new Error(`the recruiter's own access must not write to ${table}`) },
    }),
  }
}

describe('sendFeedbackLink', () => {
  beforeEach(() => { vi.mocked(sendEmail).mockReset(); links.length = 0; process.env.APP_URL = 'https://ats.example.com' })

  it('emails a link containing the raw token, but stores only its hash', async () => {
    const db = fakeDb({ id: 'k1', agency_id: 'a1', name: 'Dana Whitaker', email: 'dana@northwind.com' })
    await sendFeedbackLink(db as never, 'k1', 'Feedback needed', 'Waiting on you')

    const [to, subject, html] = vi.mocked(sendEmail).mock.calls[0]
    expect(to).toBe('dana@northwind.com')
    expect(subject).toBe('Feedback needed')
    const token = /https:\/\/ats\.example\.com\/f\/([A-Za-z0-9_-]+)/.exec(html)![1]

    const stored = links[0].row
    expect(links[0].table).toBe('feedback_links')
    expect(stored.token_hash).toBe(hashToken(token))
    expect(JSON.stringify(stored)).not.toContain(token)
    expect(stored.agency_id).toBe('a1')
  })
  it('expires the link in about 14 days', async () => {
    const db = fakeDb({ id: 'k1', agency_id: 'a1', name: 'Dana', email: 'd@x.com' })
    await sendFeedbackLink(db as never, 'k1', 's', 'i')
    const days = (Date.parse(links[0].row.expires_at) - Date.now()) / 864e5
    expect(days).toBeGreaterThan(13.9)
    expect(days).toBeLessThan(14.1)
  })
  it('refuses when the hiring manager has no email, rather than failing silently', async () => {
    const db = fakeDb({ id: 'k1', agency_id: 'a1', name: 'Dana', email: null })
    await expect(sendFeedbackLink(db as never, 'k1', 's', 'i')).rejects.toThrow('no email')
    expect(sendEmail).not.toHaveBeenCalled()
  })
  it('escapes markup in the intro and name so a candidate name cannot inject HTML', async () => {
    const db = fakeDb({ id: 'k1', agency_id: 'a1', name: '<b>Dana</b> W', email: 'd@x.com' })
    await sendFeedbackLink(db as never, 'k1', 's', '<img src=x onerror=alert(1)>')
    const html = vi.mocked(sendEmail).mock.calls[0][2]
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
  })
})
