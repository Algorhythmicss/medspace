# Invite and live queue verification

**27 December 2026 · Local release candidate, synthetic data only**

See [the operating guide](INVITE_QUEUE.md) for clinic steps, feature flags, the estimate formula and the multi-practice configuration. No production database, external patients, hosting configuration or live OAuth provider was used or changed. No deployment or usage bill was verified.

## Results

**Observed locally** · 90 passing checks across four queue and live-clinic suites. The browser checks ran against the built app. These are synthetic scenarios, including negative controls. They do not measure the number of real patients served.

| Script | Checks | Selected observations |
| --- | ---: | --- |
| [Invite queue](../scripts/test-invite-queue.ts) | 18 | 30 concurrent patients made 90 booking attempts. Their 30 views converged on 30 distinct places. Last-place contention, midnight in India, two clinics, ownership, replay, ordering, phone collisions and filtered timing passed. |
| [Invite browser](../scripts/test-invite-queue-browser.ts) | 16 | Setup through re-login, slow invite, real QR pixels, two practices, camera track teardown, inline arrival, cancellation, lost response, stale states, switching and 320/390 px layouts passed. |
| [Existing clinical core](../scripts/test-live-clinic.ts) | 29 | Previous clinic controls, arrival lifecycle, queue-only tickets, media, isolation and rollback checks passed. |
| [Existing HTTP and browser flow](../scripts/test-live-clinic-browser.ts) | 27 | Role separation, registration, simultaneous vitals, consultation, care-plan delivery on an open patient page, follow-up photos, audio, revocation and offline recovery passed. |

The release runner, type checking, ESLint and whitespace checks passed. Seven packaging targets passed their positive and omission checks. Separately, 21 additional project scripts exited successfully and 17 assessment database checks passed. Those results are outside the 90 above.

## What has to hold

A patient who confirms one invite should see exactly that practice. After confirming another invite, the same person should have one reusable ID, two separate queues and no new clinical permissions. With one online booking, checking in by ID or at reception should record one arrival and preserve the daily number. Without a booking, confirmed admission should create exactly one place. A late person can be moved or held without giving their ticket to someone else. No patient should see another person's details. An estimated wait should never advance the queue.

The end-to-end test uses two separate local PostgreSQL databases, two application processes, separate staff sessions and one patient portal. The browser initiates Google sign-in. A loopback test double verifies the PKCE exchange and issues a synthetic subject. Both queue APIs, pages, SQL writes, camera decoding, booking receipts and updates run through the application. No test identity endpoint ships in the app.

## Evidence and scope

| Evidence | Result |
| --- | --- |
| Application checkout | Branch `feat/live-clinic-flow` at base `ee776ed080573231c0521ce2155695498df8dcd5` plus the local changes. No commit or push. |
| Local toolchain | macOS, Node 24.14.0, pnpm 10.33.0, Prisma 7.10.1, PostgreSQL 17.12, Next 16.4.5, Chrome, India clinic time |
| Built app | `next start` against build `1vWFyRZDD7_Cp2QtyLymD`. The release runner built it after the schema and configuration checks. |
| Migration | `20261227143000_invite_queue`, SHA-256 `74bdc7cafc094f57ce25fd9a031d2b19171abb7e05870356ab3144ddda6c2e55` |
| Local source manifest | SHA-256 `87bfef6b959de815b3b352cdd8fd3b11cd3a5fa08942c0eb15925079c6821ba9`. 179 sorted paths in `src` excluding generated files, `prisma` and the app, TypeScript, PostCSS, Prisma and package configuration. Excludes ignored secrets, tests, documentation and build output. |
| Existing work | Compared with the pre-edit hashes of 15 locally changed files. The two package files gained only `jsqr@1.4.0`. The other 13 match their original hashes. |

## Where the answer comes from

| Boundary | Authority and guard | Observable check |
| --- | --- | --- |
| Invite → preview → consent | A four-character routing key selects an allow-listed installation. The remaining random secret must match that clinic at preview and again under lock at join. | Unknown and replaced codes fail. No clinic directory. A slow preview cannot change its destination. |
| Sign-in → membership | The authenticated subject owns one portal account. Its ID and public code must match the local membership. An index entry alone is insufficient. | The same ID works at a second practice only after a second join. A stale session or the wrong view fails even on a conditional refresh. |
| QR → file → arrival | The QR carries an ID. It needs an authenticated desk, local membership and confirmation against the current match. Only an in-person choice links an existing file. | Saved image, synthetic camera, typed ID, camera denial, repeat scan, missing booking, shared mobile and prior file checks. No new care binding on admission. |
| Online and desk writes → queue | A PostgreSQL row lock, revision checks, command receipts, presence constraints and unique indexes protect the line. The first confirmed arrival is authoritative. | A last-place race admits one person. An additional manual registration at capacity rolls back its file. Retries preserve the number, including after a response is lost. |
| Clinic state → phone | Only the owner’s ticket and anonymous numbered order leave the clinic. The current revision and server minute identify an unchanged response. A stale screen withholds estimates. | Open pages observe changes. Different users and installations, unauthorized requests, offline and pause, reconnect, sign-out and conditional refreshes exercised. |
| Arrival → timing → estimate | An attended visit with a valid start and finish supplies seconds. The server computes the pace, date, order and wait. A duration cannot create a visit, advance a ticket or select a clinical file. | Missing, paused, extreme and tiny observations are excluded. Ten usable durations out of 13 synthetic visits changed the estimate. The ten-minute floor survives a prolonged consultation. |

## Failure investigations

### A second invite during a slow preview

**Observed** on local build `tu_gv085jMCcAbfOWEoKy`. With the HOME preview pending, the synthetic patient entered the CITY invite before the first response arrived. The preview showed Neem. Confirmation produced one connection to CITY, no member in HOME and one member in CITY. This was reproduced on synthetic accounts only. No real profile was shared.

**First divergence and repair.** The displayed clinic came from the completed preview while the join request used the latest editable input. The mismatch preceded any database routing or authorization check. An ordinary one-code test did not vary the input during the request. The confirmation now stores the exact code next to its preview and disables editing during lookup. The browser regression holds the response open, checks the input and inspects both clinic databases after confirmation. It also tests a later intentional second join.

### Invitation ignored on an already-open page

**Observed** in the initial browser run. Starting on My clinics and following a link to the same path with an invite fragment left the generic sign-in screen. The expected invitation heading was missing before OAuth began. Replacing credentials or the OAuth service would not address that earlier failure.

**Supported cause.** The page read the fragment only on mount. A same-path fragment change keeps that page mounted. It now handles `hashchange` too, removes the fragment and restores a short-lived pending code through the redirect. A fresh form uses the new invite. Coverage includes actual link navigation, fragment removal, PKCE round trip and a rendered clinic QR decoded back to the identical invite.

### False failure at the QR check and a database warning

- The first test required a canvas exactly 226 pixels wide. QR rendering can round this dimension. A ready canvas and the decoded contents now determine success. A real image from the rendered ID was also fed to a synthetic Chrome camera. All captured video tracks ended after reading it.
- A PostgreSQL driver warning about overlapping calls traced to queries sharing one transaction client. Sequencing those queries removed the warning on rerun. Independent patients still exercise concurrent transactions.
- In an isolated copy, removing the ten-minute floor failed the assertion with 5 minutes against an expected 10. Relaxing the capacity comparison from `>=` to `>` failed the last-place refusal check. These mutations were absent from the app build. A deterministic check at exactly full capacity also verifies that a rejected walk-in leaves no new chart.

## Reproduction

The test fixtures **erase and rebuild synthetic rows**. Use isolated, disposable PostgreSQL databases on loopback. Do not use an existing practice, a shared development database, or any real clinic credentials. Set `LOCAL_PG_TEST_BASE` in the test shell to the disposable cluster URL including its local credentials, ending with `@127.0.0.1:5434` and no database name. Create empty databases `medspace_invite_test` and `medspace_queue_secondary_test` first. The fixture checks both paths, a synthetic clinic marker and patient names. Leave all hosted-test flags off. For the browser run, provide Playwright in the test environment or point `MEDSPACE_PLAYWRIGHT_MODULE` at its local entry point and `MEDSPACE_CHROME_PATH` at Chrome.

```sh
set -eu
export DATABASE_URL="${LOCAL_PG_TEST_BASE:?disposable local test cluster required}/medspace_invite_test"
export SECOND_CLINIC_URL="$LOCAL_PG_TEST_BASE/medspace_queue_secondary_test"
node -e 'for (const s of [process.env.DATABASE_URL, process.env.SECOND_CLINIC_URL]) { if(new URL(s).host !== "127.0.0.1:5434") process.exit(1) }'
export MEDSPACE_QUEUE_SATELLITES='{"CITY":"SECOND_CLINIC_URL"}'
export MEDSPACE_QUEUE_KEY=HOME
unset MEDSPACE_QUEUE_PORTAL_URL MEDSPACE_LIVE_HOSTED_TEST
export MEDSPACE_SITE_URL=http://127.0.0.1:3457
export MEDSPACE_SUPABASE_URL=http://127.0.0.1:3458
export MEDSPACE_SUPABASE_PUBLISHABLE_KEY=synthetic-local-only
export MEDSPACE_SESSION_SECRET="$(openssl rand -hex 48)"
export MEDSPACE_PATIENT_LINK_SECRET="$(openssl rand -hex 48)"
export MEDSPACE_PASSCODE=12345678 MEDSPACE_STAFF_PASSCODE=87654321
export MEDSPACE_LIVE_CLINIC_ENABLED=true MEDSPACE_INVITE_QUEUE_ENABLED=true
export MEDSPACE_PATIENT_ASSESSMENT_ENABLED=true MEDSPACE_PUBLIC_DEMO_ACCESS=false
export TZ=Asia/Kolkata NEXT_TELEMETRY_DISABLED=1
pnpm install --frozen-lockfile
pnpm exec prisma migrate deploy
DATABASE_URL="$SECOND_CLINIC_URL" pnpm exec prisma migrate deploy
pnpm exec tsx scripts/check-live-clinic-schema.ts
DATABASE_URL="$SECOND_CLINIC_URL" pnpm exec tsx scripts/check-live-clinic-schema.ts
pnpm exec tsx scripts/test-invite-queue.ts
node scripts/build-release.mjs
pnpm exec tsx scripts/test-invite-queue-browser.ts
pnpm exec tsc --noEmit
pnpm run lint
git diff --check
```

Run the two new suites sequentially. They share the same fixtures. The browser suite starts and closes its own applications on 3457 and 3459 and a test identity endpoint on 3458. It uses system time and the clinic's Indian calendar. Avoid running through midnight or the synthetic 23:59 closing minute. The existing clinic suites use a separate `medspace_live_clinic_test` database on the same local cluster. The existing browser suite requires a separately started server and origin on port 3008. Seed parity and migration upgrade tests used additional throwaway databases.

## Schema and recovery checks

- Applied migrations on empty databases. The live preflight checked 11 private tables, indexes, constraints and ownership. All six new tables enable RLS, revoke public access and grant no patient or anonymous data policies. Prisma reported an empty schema diff against the migrated database.
- On a disposable pre-change schema, loaded an existing numbered arrival with vitals, clinic settings and a day counter. Running the migration inside its transaction with the final commit replaced by a rollback left the old rows intact and the new accounts table absent. Applying the original migration then preserved the file, number, vitals, counter, prior pace and revision and initialized online booking off. This tests the SQL transaction before commit. It does not prove post-release rollback with newly admitted patients.
- Seed parity matched all nine patients across 31 fields, the singleton clinic, formulary, saved sets and sample queue. The private document scanner integration skipped because no endpoint was configured. Upload quarantine remains active. QR decoding uses local browser code independently of that scanner.

## Pilot decision and limits

**Locally verified.** The browser journey and independent database reads support testing with a clinic under supervision after the target installation is prepared. Real ETA accuracy, whether the queue saves time over paper, patient retention, live auth reliability, accessibility on target devices and running costs remain **unknown**.

1. Before accepting real bookings, check the intended build, backups, migration and RLS on each target. Verify each practice maps to its own database and credentials. Test the actual Google callback, HTTPS, camera permission, QR readability, weak-network recovery and a complete synthetic appointment. Keep online booking off during setup. No live deployment or recovery drill was authorized by this task.
2. Pilot with a single active doctor. Ensure reception can handle a shared phone, a forwarded invite, a patient without a phone, a late arrival and a lost response. A forwarded invitation can be used to join. Replacing it stops further use of that code and preserves existing memberships. Individual member removal and account recovery are still open product questions.
3. Compare observed arrival, call, chart opening, interruption and finish times with the estimates. Record anonymous timing differences, including early calls and long overruns, across normal and busy periods. Review human verification time and lookup-to-arrival time. Unmarked interruptions and abandoned open consultations can skew the estimate. The timer is advisory.
4. Stop new bookings if a place is duplicated, a wrong identity or clinic appears, an access boundary fails, or the queue and reception disagree after refresh. Reconcile both days from the authoritative clinic records. Have reception maintain an independent paper list through outages. Preserve identifiers and audit evidence without copying raw patient details into debugging logs. See [operational recovery](INVITE_QUEUE.md#operational-recovery) before changing application versions.
