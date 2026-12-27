# Public reviewer access — 8 November 2026

The owner confirmed that `medspace-nu.vercel.app` contains only synthetic/demo data and explicitly requested visible passcodes for application reviewers.

When `MEDSPACE_PUBLIC_DEMO_ACCESS=true`, `/login` displays the configured doctor passcode beside a Demo access note; `/login?desk=1` displays the separate staff passcode. Values are read server-side from the existing runtime configuration, never duplicated in source. Missing, disabled or colliding staff credentials are not advertised. The synthetic-data notice replaces the contradictory instruction not to share the passcode.

The setting is off by default. Existing authentication, role checks and throttling remain in place. This setting makes both roles publicly accessible by design; it is only for this synthetic demonstration. Before any real patient use, disable it, rotate both published passcodes and invalidate existing sessions by rotating the session secret.

The welcome screen opens a dismissible feature guide on the first visit in a browser tab. Doctor, Patient and Staff selectors explain implemented capabilities and the practical problems they address. The original role chooser remains underneath; an Explore what Medspace does button reopens the guide. The patient section explains how to reach a synthetic care plan from the doctor chart. Live-clinic and assessment entries follow their existing feature flags. No automated diagnosis, automated messaging, exact waits or active document scanning are claimed.

Validation: `node --import tsx scripts/test-demo-access.ts` covers disabled/unset flags, role selection and missing/colliding credentials. The deployment configuration guard also accepts Vercel CLI's exact `name: medspace` and `version: 2` metadata; other fields, wrong metadata values, altered build gates and broadened deployment branches remain rejected. Release and browser verification are recorded after publication.
