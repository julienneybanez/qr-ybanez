# Presense — SmartScan Hackathon 2026

**Pitch:** The attendance system that verifies presence, not just a scan.

## Release checklist

This branch is a coordinated application/backend upgrade. Do not apply the new database migration to the current production database without a tested cutover. Legacy clients use different check-in endpoints.

1. Create an isolated Supabase staging project; back up production separately before any eventual migration. For a fresh project, apply `supabase/schema.sql` and then `supabase/presense-migration.sql` in SQL Editor. For an existing database already on the canonical baseline, apply the Presense migration once after taking a verified backup; do not rerun the baseline schema in production. Review missing historical migrations or schema drift first.
2. Set the staging URL and public anon key in `.env.local` (see `.env.example`). Use synthetic roster entries, accounts, and events for the demo.
3. Confirm the administrator's email and existing admin role using trusted database access. Existing non-admin accounts require re-verification after the upgrade. Import student roster records from Verification before registering/verifying students; approve staff accounts explicitly. Do not grant staff access to unverified accounts.
4. Configure the new Expo project: `npx eas init`. The Android package is `com.presense.app`, so the new app installs separately from the legacy package. Check Expo project ownership before linking. Build a preview APK with `npx eas build --platform android --profile preview`; install on at least two devices.
5. Configure AI on the **server**, not in the app. In the Supabase Dashboard Edge Function secrets, set `GEMINI_API_KEY` and `GEMINI_MODEL` to a valid Gemini key and a supported Flash model for that account. Deploy with `supabase functions deploy presense-ai --project-ref YOUR_STAGING_PROJECT_REF`. Keep JWT verification enabled. Test with a verified teacher and student account.
6. Run the rehearsal checklist below. Only after it passes should the team schedule production migration and release. Rename the GitHub repository to Presense as a separate coordinated step and update remote links/build integrations.

## AI integration and boundaries

| AI workflow | Input | Output and human control |
|---|---|---|
| Event draft | Teacher's event description | Editable title/description draft, never automatically published |
| Event analysis | Authorized aggregate event metrics | Summary, observations and suggested actions |
| Integrity interpretation | Authorized deterministic scan-pattern evidence, excluding direct identity | Explanation and suggested review, not an accusation |
| Correction assistance | Staff-entered de-identified description | Suggested review response; staff decides |
| Student recap | Student's own aggregate activity | Personal participation summary and recommendations |
| Attendance questions | Authorized aggregate context and user question | Contextual answer, no arbitrary database queries |

Database RPCs enforce authorization and rate limits before the edge function calls Gemini. The edge function validates structured output; errors are surfaced with a safe fallback. No scan depends on an LLM. Never include student names, emails or identifiers in free-form AI prompts.

## Security design

- A verified school account and matching eligible roster are required for student check-ins.
- QR tokens are random, short-lived, hashed in storage and bound to an event checkpoint; a stale QR cannot authorize a later checkpoint.
- Database server time is authoritative. Duplicate scans are idempotent; checkpoint order is enforced.
- An installation credential is bound to an account; an admin can reset it. It is not hardware attestation and does not stop all multi-account/device sharing.
- When configured, venue checks use foreground device-reported location and reject insufficient accuracy; raw scan coordinates are not retained. Location can be spoofed and is not proof of physical presence.
- Live QR sharing within the token window remains possible. Staff-approved exceptions and audit evidence support human review; risk signals never automatically determine guilt.
- RLS and role-checked RPCs guard records and block direct attendance inserts.
- Native authentication uses SecureStore; web authentication uses browser storage. Protect shared devices and sign out between users.
- Administrators can purge old scan telemetry. Define retention and consent requirements with the school before collecting real student data.
- Certificate verification returns completion validity without publicly exposing the student's name.

Attendance statistics use the current eligible roster; they are not historical snapshots. No offline check-in synchronization, device hardware attestation or automatic face recognition is claimed.

## Rubric and test evidence

| Rubric | Evidence to demonstrate |
|---|---|
| Functionality (20%) | Create event → verify roster → issue QR → complete attendance → passport |
| Security (25%) | Expired QR, wrong checkpoint, unapproved account, ineligible student, duplicate and device mismatch |
| Innovation/AI (15%) | Editable Gemini event draft and aggregate-based event insights |
| UX (10%) | Blue/white branding, role-based home, event wizard, camera feedback and progress |
| Technical (10%) | Typed service layer, PostgreSQL RLS, deterministic RPCs, isolated AI service |
| Pitch (10%) | Eight-minute sequence below; demonstrate real actions, not mock outputs |
| Docs/testing (10%) | Reproduction commands, migration guide and recorded regression cases |

Automated evidence: `npm run typecheck` passed; `npm run test:db` passed 36 named regression checks on local PGlite, including migration, permissions, eligibility, expiry, checkpoint completion, venue, certificate verification, manual checks, and AI authorization. This is not a hosted or device test.

### Native rehearsal checklist (not yet verified)

- [ ] Verify selected staging project and admin access.
- [ ] Open preview APK on two Android devices.
- [ ] Register synthetic student and approve staff; verify denied access for pending accounts.
- [ ] Create a scoped event, project its live QR, scan from second device, confirm live counts.
- [ ] Repeat scan and confirm no duplicate; attempt wrong device and expired code.
- [ ] Test location permission denial and off-site path if enabled.
- [ ] Complete entry/exit checkpoints, open passport, issue and verify certificate.
- [ ] Complete staff-assisted check-in; verify reason and audit trail.
- [ ] Test Gemini event draft, metrics report and integrity explanation with synthetic data.
- [ ] Disable AI/network briefly; confirm graceful errors and that scanning does not call AI.
- [ ] Verify readable UI under large font, small screens, keyboard and camera permission errors.
- [ ] Rehearse full pitch and backup screen recording (from actual working system).

## Eight-minute live demonstration

| Time | Presenter / action |
|---|---|
| 0:00–0:45 | Problem: static attendance codes can be shared, and processing is slow. |
| 0:45–1:15 | Introduce Presense and show role-based screens. |
| 1:15–2:30 | Teacher uses AI to draft an event, confirms requirements, chooses eligible audience and checkpoints. |
| 2:30–4:00 | Project QR, scan as verified student, show live counts and duplicate prevention. |
| 4:00–5:00 | Demonstrate one rejected attempt: expired code or ineligible account; explain remaining proxy limitations. |
| 5:00–6:00 | Show staff integrity evidence and AI interpretation; emphasize human decisions. |
| 6:00–7:00 | Show completed passport and certificate using prepared legitimate synthetic attendance. |
| 7:00–8:00 | Architecture, verified test evidence, privacy boundaries, and closing pitch. |

**Closing line:** Presense makes every scan count — and every attendance decision accountable.
