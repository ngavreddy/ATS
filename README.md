# Agency ATS

A recruiting agency ATS: client magic-link feedback, hiring-manager-approved evaluation criteria,
automatic scorecards, placements and billing.

Stack: Next.js 15, Supabase (Postgres + Auth), Netlify, Claude.

- `src/` the app
- `supabase/migrations/` the database, run in this order in the Supabase SQL Editor
- `supabase/tests/database/` database tests (run automatically by GitHub Actions)
- `netlify.toml` build settings (runs the unit tests before every deploy)

Secrets live in Netlify environment variables, never in this repository.

## Updates

- **Update 2** adds candidate search and profiles (with resume upload), clients as a CRM (client → contacts), a benefits checklist on reqs,
  editing for reqs and candidates, and a **Setup check** page (bottom of the left menu) that tells you what is missing.
  After deploying it, run these two files in the Supabase SQL Editor, in order:
  `supabase/migrations/20260924000000_profiles_crm_benefits.sql`, then `supabase/migrations/20260924000100_resume_storage.sql`.
- **Update 3** (December 2026)
  - The hiring manager page separates **Submitted by your recruiting team** (name, resume, LinkedIn, your note) from **Suggested matches** (anonymous).
  - A hiring manager's pass is feedback. The recruiter decides what happens next, and reminders stop.
  - Permanent submittal records: the database sets the times, and history cannot be edited or deleted. See "Submittal record" on any submittal.
  - Recruiters can approve criteria (live call, email, or internally). It is always recorded as the recruiter's approval.
  - Confidential reqs, visible to their owner, agency owners and admins, and people added on the req page.
  - Package security updates. The one-time `unpack.yml` workflow is gone.

### Installing Update 3

1. Try it on a separate Supabase test project first, and take a backup of the live database.
2. Put the code on a branch and open a pull request. Wait for both checks (app and database) to pass.
3. In the live project's Supabase SQL Editor, run all of `supabase/migrations/20261229000000_hm_view_records_access.sql` once.
4. Merge the pull request straight away. Between steps 3 and 4 the old app cannot create working hiring manager links, so send none.
5. Open **Setup check** (bottom of the left menu). Everything should be ticked.
6. Tick **Confidential search** on any req that needs it. Existing reqs stay visible to the whole team until you do.

Good to know:
- Someone with a submittal on record cannot be deleted. For a privacy request, clear their contact details on the profile and get legal advice on the submittal log.
- The project owner in Supabase can still switch database protections off. Limit who has that login.
