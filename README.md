# NextStop

NextStop helps college students find opportunities, check official requirements and track applications. The starter catalog contains 36 organizer-sourced records across 12 categories. Dates are included when an organizer published a cutoff. Resources without a confirmed cutoff stay evergreen, with their availability explained on the listing.

## Start without Supabase

Use Node.js 22 or newer.

```text
npm ci
npm start
```

Open [NextStop](http://127.0.0.1:4175/). Without Supabase variables, the server runs the local demo alongside the organizer-reviewed catalog. Guest saves are kept in browser storage and demo accounts use local files. The demo reviewer key is generated in prototype/.demo-reviewer-key. Keep the key private.

## Run Supabase locally

Start Docker Desktop, then use the pinned CLI from this project.

```text
npm ci
npx supabase start
npx supabase status
```

Copy .env.example to .env. Set SUPABASE_URL to the local API URL and SUPABASE_ANON_KEY to the publishable/anon key printed by the CLI. Start NextStop with npm start. The local Auth inbox URL is listed by supabase status.

Use an email link to sign in or recover access. Guest browsing works without an account. The account panel offers to import browser saves that can be matched to a published record. Unmatched demo items remain in local storage. Reminders are derived again from published deadlines and saved statuses. Browser storage is scoped to the preview origin, so use the same host and port as the original guest session if importing existing saves.

To enable Google OAuth, configure the provider in Supabase with a Google OAuth web client. In Google Cloud, authorize the Supabase Auth callback URL. In Supabase, allow the NextStop application return URL. Then set NEXTSTOP_GOOGLE_AUTH=true and restart the app. The app only needs the public key. Keep the provider secret in Supabase.

## Data model

| Table | Purpose |
| --- | --- |
| profiles | One row per Auth user, private profile, student/reviewer/admin role, reminder preference |
| opportunities | Organizer links, listing details, eligibility, publication and verification state |
| saved_items | Private application notes and status, unique per user and opportunity |
| reports | Guest or student issues routed to reviewers |
| reminder_outbox | Private pending reminders, deduplicated per user and deadline |

The browser data module selects either Supabase or the local demo API. Postgres row-level security controls visibility and ownership. The signup trigger creates a student profile. Only a trusted database administrator can promote a role. Email reminders are queued locally in the database and need a delivery worker before launch.

## Reviewer guide

Sign up first, then use the Supabase SQL editor as a database administrator to set the intended account to reviewer.

```sql
update public.profiles
set role = 'reviewer'
where id = (select id from auth.users where email = 'reviewer@example.test');
```

Sign in and open Review. Import a JSON array with slug, title, category, and official_url for each record. Optional fields include eligibility, fee_text, deadline, description, organization, opens_at and apply_url. Use an ISO 8601 deadline with its time zone. A matching unchanged slug is counted as a duplicate, past deadlines are skipped, and changed records return to review. Check the organizer source before approving. Withdrawal removes the listing from student discovery. Reviewers can also read and resolve reports.

## Hosted Supabase

Create a project under an authorized account, link it with npx supabase link --project-ref PROJECT_REF, and apply migrations with npx supabase db push. To seed a new hosted database, use npx supabase db push --include-seed after reviewing the seed content. Set the hosted URL and publishable key in the deployed app environment. Configure Auth site and return URLs, provider credentials and email delivery with the hosting domain.

## Checks

- npm run build checks the JavaScript and assembles the server and browser files in dist/. Install production dependencies in dist/ before running that copy.
- npm test checks branding and flagship catalog coverage.
- npx supabase test db checks guest visibility, user isolation, reminder dedupe and review transitions against local Postgres.

See the [Supabase local development guide](https://supabase.com/docs/guides/local-development).
