# Presense

**Be present. Be recognized.**
AI-assisted campus attendance and digital participation passport, built for SmartScan Hackathon 2026.

Presense is an Expo / React Native application with a Supabase PostgreSQL backend. Students scan time-bound event QR codes; verified staff manage events, attendance, and exceptions; administrators manage eligibility and access.

## Run locally

1. Install Node.js LTS and run `npm ci`.
2. Copy `.env.example` to `.env.local` and configure the **staging** Supabase URL and public anon key.
3. Prepare the staging database and optional AI service as described in [HACKATHON.md](HACKATHON.md).
4. Run `npm start`. Use a compatible Expo development build for native camera, secure storage, location and haptics; use `npm run web` for browser testing.

Never put a service-role key or Gemini API key in an Expo environment variable.

## What Presense does

- Roster-matched school accounts, staff approvals, role-specific home screens.
- Event creation and audience selection; rotating checkpoint-bound QR codes; optional venue checks.
- Single, entry/exit, or entry/midpoint/exit attendance with live completion counts.
- Staff-assisted check-ins and correction review with traceable reasons.
- Digital participation passport and verifiable completion certificates.
- AI event drafting, de-identified attendance summaries, integrity explanations, correction assistance, and student recaps.
- Blue-and-white branding, clearer status feedback, accessible event controls and scan feedback.

## Architecture

```mermaid
flowchart TD
    A[Expo app] --> B[Supabase Auth]
    A --> C[Database RPCs]
    B --> C
    C --> D[PostgreSQL + RLS]
    A --> E[Presense AI Edge Function]
    E --> C
    E --> F[Gemini]
```

QR issuance and check-in validation are deterministic server-side functions. The AI service receives limited task-specific context, never controls attendance validity, and runs on demand. A failed AI call does not prevent scanning.

| Location | Purpose |
|---|---|
| `app/` | Expo Router screens |
| `components/` | Shared UI and feature-specific components |
| `lib/` | Typed client service modules |
| `supabase/schema.sql` | Original baseline schema |
| `supabase/presense-migration.sql` | Presense database upgrade |
| `supabase/functions/presense-ai/` | Server-only Gemini integration |
| `tests/database.mjs` | Reproducible local database regression tests |

## Verify

```sh
npm run typecheck
npm run test:db
npx expo export --platform web
```

The database tests run against an isolated in-memory PostgreSQL-compatible PGlite instance with synthetic users. They do not contact production. A native-device rehearsal and real hosted Supabase/AI smoke test remain required before release.

See [the deployment and hackathon guide](HACKATHON.md) for migration precautions, test scenarios, and the eight-minute demonstration.
