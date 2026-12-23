# NxtUp

NxtUp helps college students find opportunities, check official requirements and track applications. The starter catalog contains 36 organizer-sourced records across 12 categories. Dates are included when an organizer published a cutoff. Resources without a confirmed cutoff stay evergreen, with their availability explained on the listing.

## Start without Supabase

Use Node.js 22 or newer.

```text
npm ci
npm start
```

Open [NxtUp](http://127.0.0.1:4175/). Without Supabase variables, the server runs the local demo alongside the organizer-reviewed catalog. Guest saves are kept in browser storage and demo accounts use local files. The demo reviewer key is generated in prototype/.demo-reviewer-key. Keep the key private.

## Run Supabase locally

Start Docker Desktop, then use the pinned CLI from this project.

```text
npm ci
npx supabase start
npx supabase status
```

Copy .env.example to .env. Set SUPABASE_URL to the local API URL and SUPABASE_ANON_KEY to the publishable/anon key printed by the CLI. Start NxtUp with npm start. The local Auth inbox URL is listed by supabase status.

Use an email link to sign in or recover access. Guest browsing works without an account. The account panel offers to import browser saves that can be matched to a published record. Unmatched demo items remain in local storage. Reminders are derived again from published deadlines and saved statuses. Browser storage is scoped to the preview origin, so use the same host and port as the original guest session if importing existing saves.

To enable Google OAuth, configure the provider in Supabase with a Google OAuth web client. In Google Cloud, authorize the Supabase Auth callback URL. In Supabase, allow the NxtUp application return URL. Then set NXTUP_GOOGLE_AUTH=true and restart the app. The app only needs the public key. Keep the provider secret in Supabase.

## Data model

| Table | Purpose |
| --- | --- |
| profiles | One row per Auth user, private profile, student/reviewer/admin role, reminder preference |
| opportunities | Organizer links, listing details, eligibility, publication and verification state |
| saved_items | Private application notes and status, unique per user and opportunity |
| reports | Guest or student issues routed to reviewers |
| reminder_outbox | Private pending reminders, deduplicated per user and deadline |

The browser data module selects either Supabase or the local demo API. Postgres row-level security controls visibility and ownership. The signup trigger creates a student profile. Only a trusted database administrator can promote a role. Email reminders are queued in Postgres and are delivered by the optional Resend worker described below.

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

## Opportunity ingestion

The reviewer workspace offers **Run Ingestion Now** and the equivalent `npm run ingest` command. Run the app first. With Supabase configured, the CLI uses a current reviewer access token supplied through `NXTUP_INGEST_TOKEN`; the browser uses its signed-in session. With no Supabase configuration, the CLI uses the local reviewer key. Run `npm run ingest -- --watch` to collect immediately and repeat every 24 hours while the process is running, or schedule the one-shot command with a local task runner.

| Adapter | Default source and conditions |
| --- | --- |
| Internships | [Summer2027-Internships](https://github.com/vanshb03/Summer2027-Internships), [MIT license](https://github.com/vanshb03/Summer2027-Internships/blob/dev/LICENSE.txt). The adapter checks GitHub's SPDX identifier and imports table facts. The default list primarily covers North American roles. |
| Funding | [NSF Funding RSS](https://www.nsf.gov/rss), filtered for student grants, scholarships, fellowships and open-source mentorship. Review country and applicant eligibility before approval. |
| Hackathons | Set `NXTUP_MLH_FEED_URL` and/or `NXTUP_DEVPOST_RSS_URL` only for an official or explicitly permitted syndication endpoint. These sources are disabled by default. The adapter does not scrape event pages. |

Set `NXTUP_TRACKER_REPO` to choose another MIT or CC0-1.0 tracker and `NXTUP_FUNDING_RSS_URL` for a permitted funding syndication feed. RSS publication dates and event end dates are never used as application deadlines. Fees appear only when supplied by a source or reviewer. Fellowships retain a source tag within the existing Scholarships category, and open-source mentorship uses Open source.

Students submit an organizer URL, eligibility note and fee through **Submit Opportunity**. The queue stores a generated description, source facts and provenance. New records stay pending. A repeated title and organization updates the last-seen timestamp without changing reviewer decisions. Use **Edit & approve** to correct a listing first, **Reject** to withdraw it, or **Dismiss expired** to clear expired candidates from the pending queue.

## Free hosting on GitHub Pages

In the repository, open Settings → Pages and set Source to **GitHub Actions**. Every push to `main` then tests, builds and publishes the guest version at <https://thenandiniar.github.io/NxtUp/>. It has the verified catalog, search and browser-only saves. Accounts, submissions, review and email reminders are not included.

## 1-Click Deploy to Vercel

This repository is linked to the `nxtup` project on Vercel. Pushes to `main` publish the production site, and other branches get preview deployments. The steps below cover a new project or connecting Supabase.

**Quick start:** import the repository into Vercel and deploy with no environment variables. The site runs in guest mode with the verified catalog, search and browser-only saves. Accounts, submissions, review and email reminders stay off until Supabase is configured. To enable them, follow the steps below and redeploy.

1. Link the hosted Supabase project and apply all migrations with `npx supabase db push`. Include the seed only on a database where you want the starter catalog.
2. [Import NxtUp into Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fthenandiniar%2FNxtUp&project-name=nxtup). Select the repository root and the Other framework preset. The checked-in config runs `npm run build`, serves `dist/public`, and uses the root `api/` functions.
3. Use the `nxtup` Vercel project name. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or their unprefixed aliases), plus the exact HTTPS `SITE_URL` for the deployed app. Configure the same site and redirect URL in Supabase Auth. Smoke-test sign-in with the project's configured Auth mail transport.
4. To enable deadline emails, add the server-only `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `CRON_SECRET` (at least 16 characters), and `NXTUP_UNSUBSCRIBE_SECRET` (at least 32 characters). The sender address must use a domain verified in Resend. Keep these values out of public variables and Git.
5. Deploy or redeploy. Test a correction request and verify it appears in the authenticated reviewer workspace. Run a controlled reminder check with a consenting test account before enabling production delivery.

The configured cron runs daily at 03:00 UTC. Vercel Hobby is for eligible personal noncommercial sites and its cron can run within the scheduled hour. A delayed job can miss a deadline, so reminders supplement the organizer's dates. The worker sends at most one reminder per saved opportunity and deadline. It uses the 24-hour template when the first eligible delivery is within 24 hours, otherwise the seven-day template. Applied, closed, expired, and opted-out records are excluded. The browser records the account's time zone when the reminder preference changes.

The outbox reserves at most 100 delivery attempts per UTC day and claims 30 per job by default. `NXTUP_EMAIL_BATCH_SIZE` can adjust the batch up to that cap. Resend's free allowance is shared with any other sending under the same account. Delivery failures are counted and are not automatically retried, including ambiguous provider timeouts. With no Resend key, the worker logs preview mode without claiming rows or sending email. The email-client one-click unsubscribe POST disables reminders immediately, while opening the footer link in a browser asks for confirmation to prevent link scanners from unsubscribing users.

[Resend pricing](https://resend.com/pricing) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
