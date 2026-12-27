# MedSpace open questions

## Pilot questions · 27 December 2026

- Can reception verify a shared mobile efficiently? Can a solo doctor use the collapsed fallback during a busy session?
- How often do patients arrive late or without a phone? Observe whether explicit hold and restore are sufficient before adding automatic rules.
- Measure the difference between the displayed wait and the actual call. How often do opening a file, interruptions and saving disagree with the actual consultation?
- Before expanding, decide how to support dependent profiles, lost IDs, individual clinic revocation, split shifts and simultaneous doctors in one practice. The current unit is one person per Google account and one active consultation per clinical installation.

## Follow-up after the authorized live build — 3 November 2026

The implementation choices are settled for this release; do not block the requested build on the research questions below. During the clinic pilot, validate the conservative buffer, comprehensibility of number versus position, shared-phone identity checks, progress-photo instructions, actual microphone/browser permissions and patient handoff. Confirm record retention/export and storage policy before raising the bounded private-media allowance. Hosted scanning remains paused for budget. No physical-device, clinical-validity or outcome claim follows from synthetic acceptance tests.

