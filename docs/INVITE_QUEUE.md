# Invite-only queue

Local implementation in the original MedSpace clinical app, 27 December 2026. See [the verification record](VERIFICATION-INVITE-QUEUE.md) for tested behavior and limitations.

## Run a clinic day

1. **Doctor** – in Clinic setup, enter the average number of minutes per consultation. In Today → Live queue → Booking hours, confirm operating days, opening and closing time, daily capacity and the online booking checkbox. Save. Review the actual schedule before inviting anyone. New clinics begin with online booking off. The editable starting values are Monday to Saturday, 9 am to 6 pm, and 40 visits a day.
2. **Reception or doctor** – open Invite patients. The clinic may show its QR or copy the link or code. A doctor can replace a leaked invite. Existing members retain access. The app sends no messages on its own.
3. **Patient** – use the invite link, or scan the QR or enter the code on Patient home. Sign in with Google. A recognized invite opens automatically. Tap Join clinic to share a name, Indian mobile and patient ID with a new clinic. Once connected, return to My clinics without the invite. Select today or tomorrow and book one numbered place. A returning patient with multiple connections uses the clinic selector. The app exposes no search for other clinics, featured providers or cross-clinic comparisons.
4. **At the desk** – ask for My ID. Scan it, read an image of it or enter the code starting with MS. Check name and mobile, then confirm. When someone already booked, the original number stays in place and the server records the arrival. New walk-ins receive the next number. Without a device, confirm arrival on the booking, search by name, mobile or file number, or register manually. A manual visit can still use a short-lived personal wait link. The patient app always presents one reusable identity QR.
5. **Shared phone** – confirm any file match in person. If the number belongs to someone else, use Different person. If a prior file already has an ID, ask for the original account. A mobile number alone never grants access to a chart. For a consequential mismatch, stop and have the doctor verify identity.
6. **Late patient** – choose Reorder beside Waiting. Tap a patient or use the arrows, choose a position and reason, then tap Move. You can also hold a person outside the active line. Tap Done to return to the normal view. Restore at the end or confirm their arrival and reposition as needed. The number stays the same. Waiting position excludes the active doctor slot. A pause suppresses estimates and new online bookings for today while preserving places. Closing a date stops new places. Existing appointments remain visible and need human communication.
7. **Consultation** – call an arrived patient and start, open their called file or use Open & start. A new visit screen for a waiting, attended patient also starts the timer. Opening a historical chart for review alone does not. Saving the visit completes the queue entry in the same transaction. A doctor may explicitly switch to another present patient. Finish a clinical draft before switching. The switch moves the queue and timers only and never fabricates a saved prescription or note.

## Three independent credentials

| Item | Who presents it | Effect |
| --- | --- | --- |
| Clinic invite | Clinic, to an existing patient | Allows preview and explicit membership at one practice after Google sign-in. A single shared invite is forwardable. |
| My ID | Patient, to the clinic | Stable random lookup code across connected practices. QR contains only that code. Reception or a doctor must be authenticated locally. |
| Queue-only ticket | Reception, for a manual walk-in | The existing expiring ticket reads only its own visit and approximate place. It cannot establish membership, sign in or open a chart. |

The main portal uses one Google sign-in for My clinics and Care plan. The verified provider subject restores the existing queue ID and any doctor-approved plan. A family account with several approved plans must choose a person before opening the chart. A new plan link can open that specific file while the account is pending. A queue ID or an email match alone cannot open a plan. Older sessions may need one fresh Google sign-in. Staff should verify identity before linking files. Sign-out clears both sessions and any pending plan choice.

A verified Google subject owns one queue profile. The mobile number is supplied by the user and receives no SMS verification. The portal session is a 60-day HTTP-only cookie with server-side revocation on sign-out. Invite links use a URL fragment, stripped after reading. A pending invite can survive a Google redirect in tab storage for ten minutes. If that storage is blocked, the patient can enter the code again. Always sign out on a shared phone.

## One line and two days

- India time defines the two date keys. A booking is a place for a day, with no specific time slot. The board shows numbers, availability, and the user's own details. Other patients’ names, contact details, files, account references, clinical notes and visit IDs stay off the patient projection.
- A new online reservation has a null arrival and no patient file reference. Staff verify or create a local file on arrival. A shared phone match prompts a decision. Number allocation, arrival, call, move, cancellation, restore and documented visit completion serialize on the existing clinic row. Receipts bind a UUID to the actor, operation and payload. Database indexes independently guard the number, member, patient and single consultation slot.
- Confirmed or held bookings, current consultations and completed visits consume the daily limit when online booking is enabled. Cancellation releases capacity while retiring that number. Holds remove the person from estimates, preserving their booking. Today's pause leaves tomorrow bookable. A dated closure also blocks new manual arrivals. Outside online hours staff can still handle actual walk-ins. No automatic lateness penalties.
- A clinic must have connectivity to confirm writes. A slow or lost response offers the same command again. The board checks in the foreground, on focus and on reconnect. Clinic views check roughly every five seconds, patient app views every six seconds, with a retry delay up to thirty seconds. The revision and server minute let unchanged requests return 204 after authorization. No subscription server, payment gateway, SMS provider, geocoding API or hosted QR decoder is introduced.

## How estimates work

The ticket shows the stable number, the current position, the people ahead and the buffered estimate. The green marker moves closer to the doctor when fewer people are ahead. The moving light signals live updates. It does not represent elapsed time. Paused, held and disconnected states stop the indicator.

The starting average is the doctor’s estimate. For each place ahead add that average plus half of it rounded up, with at least five minutes of buffer. In a consultation subtract elapsed server time from that block, keeping half the average as reserve. Round up to five minutes. While anyone is ahead, the displayed wait stays at least ten minutes even when the active visit overruns. Only a confirmed change in position can move someone to the front. Called and consulting are separate states. Unconfirmed bookings count until held or cancelled. Tomorrow and before opening, a booked patient sees an approximate turn based on opening time, never a running countdown. A held ticket, pause, stale connection or missing starting average suppresses the wait.

The engine uses up to 60 recent completed, attended durations. It excludes missing starts, starts before arrival, interruptions marked by pause or return, durations under 60 seconds and durations over four hours. A robust filter rejects deviations from the median larger than the greatest of three minutes, 60% of the median and three median absolute deviations. The 60th percentile of retained durations receives weight `min(1, retained / 20)` after at least five usable visits. The doctor can see the starting and learned pace. This is a heuristic. An unmarked interruption inside those bounds can still bias it. Changes should be evaluated against actual patient call times.

## Configuration

Use the existing clinic credentials, database, session and patient secrets. Configure `MEDSPACE_SITE_URL` to the canonical HTTPS origin and the existing `MEDSPACE_SUPABASE_URL` and `MEDSPACE_SUPABASE_PUBLISHABLE_KEY` for Google sign-in, with the portal origin’s `/auth/callback` allowed. Camera access requires a secure browser context and permission. Loopback is suitable for development. QR image reading and typing remain available when camera access is denied. QR frames and images are decoded on-device.

- `MEDSPACE_LIVE_CLINIC_ENABLED=true` runs the live flow. The new feature follows that flag, unless `MEDSPACE_INVITE_QUEUE_ENABLED=false` or the synthetic public demo flag is on. The latter is unsuitable for real clinics.
- Apply `prisma/migrations/20261227143000_invite_queue/migration.sql` after the existing live clinic migration in each installation. Run `pnpm exec tsx scripts/check-live-clinic-schema.ts` against each target. Confirm the role boundaries, Google redirect, actual phones, daylight and low-light scanning, disconnections and visit saving using synthetic accounts before a clinic pilot.
- Database and hosting fees depend on the existing plans and volume. A continuously visible clinic screen schedules roughly 720 refreshes per hour, and an open patient view roughly 600. Focus, mutations, hidden screens, backoff and platform behavior change the actual total. A 204 saves work and bytes while still making a request. Check usage before expanding.

## Several practices

One clinical installation has one clinic, one doctor slot and its own database, staff credentials and signing secrets. To serve multiple independent practices from one patient app, designate one private installation as the patient portal. Use distinct origins and stable four-character uppercase or numeric keys. One installation needs no extra directory configuration.

| Location | Variable | Example |
| --- | --- | --- |
| Main portal | `MEDSPACE_QUEUE_KEY` | `HOME` (default) |
| Main portal | `MEDSPACE_QUEUE_SATELLITES` | `{"CITY":"CITY_QUEUE_DATABASE_URL"}` |
| Main portal | `CITY_QUEUE_DATABASE_URL` | A protected server-side connection to the second clinic’s queue database |
| Second clinic | `MEDSPACE_QUEUE_KEY` | `CITY` |
| Second clinic | `MEDSPACE_QUEUE_PORTAL_URL` | `https://patients.example.invalid`, the main portal origin |
| Second clinic | `MEDSPACE_SITE_URL` | Its own distinct clinical origin |

Clients never supply connection strings. Keys are routing labels and confer no authorization. Never reuse a key for a different practice. The portal keeps a connection index, while each clinic checks its own membership. A repeated join repairs a failed index write. Independent clinical apps always read their local database. The portal is a trusted backend with access to participating queue databases. Before production, provision limited backend credentials, review database access and pool limits, and verify the mapping. Do not give the portal a clinic's staff passcode, secrets or an unrestricted production database owner credential. Keep anon and authenticated PostgREST roles denied. Shared simultaneous doctor slots, family profiles, account corrections and individual member removal need separate workflows.

## Operational recovery

If something looks wrong, stop new online bookings in Booking hours, pause a moving queue if needed and reconcile existing numbered arrivals at the desk. Distribute a fresh invite for an exposed code. Check both dates in each practice. Keep the schema-compatible app serving existing reservations while they are resolved. Do not revert directly to a pre-migration client that assumes every row already has a patient and an arrival. A code rollback requires first draining or reconciling all reservations, accounting for retained historical rows with nullable fields and verifying the target reader against a restored copy. Keep audit records and backups. See [verification and limits](VERIFICATION-INVITE-QUEUE.md).
