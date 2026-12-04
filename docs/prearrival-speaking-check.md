# Pre-arrival Speaking Check — 2026-12-04
Public: /speaking-check
Local staff: /admineng/speaking-check (Staff home → Pre-arrival Speaking)

## Source and selection
User-provided CamScanner 12-4-26 14.37.pdf. Only purple-marked printed questions, handwritten word tasks and marked pictures are used.
- Page 2: hometown Q1/Q2/Q4 and two handwritten travel questions (younger pool).
- Page 3: weekday B1, study preference B8, smartphone C3 (older pool).
- Handwritten Explain: tiptoe, melt, drip, blunt, portable, whisk.
- Handwritten Make sentence: bunch, bite, stir, stale, shrink, fray.
- Page 4 marked city pair and page 5 marked lost-child picture. Per the user's latest direction, BOTH are picture-description tasks. Display Korean instructions; play English then Korean. No answer/model sentence shown.
- Ten questions per child: 3 age-specific conversation, 2 word explanation, 3 sentence-making, 2 picture descriptions. Choice freezes on session creation.
- English: Ana neural voice +10%; Korean picture guidance: SunHi +10%. Audio generated once with edge-tts 7.3.1 after the old 7.2.8 transport failed. No student recordings sent to a synthesis provider.

## Data and staff access
Private Supabase bucket prearrival-speaking, 3MB per answer, 1–90 seconds. Session owner uses a random token stored only in this tab's sessionStorage; database stores SHA-256 token hash. Draft resumes for 72 hours. Consent text covers name, age band and recordings for lesson preparation.
Staff route requires active signed staff session with local_teacher or korean_admin role. Audio URLs expire after 10 minutes. Tables have RLS and no anon/authenticated direct grants; service-role-only APIs enforce access.
No name-based auto-match, automatic level assignment or pronunciation score. Review notes use optimistic concurrency. Test submissions must be identified as synthetic.
Do not mark browser emulation as a physical-device or child trial.

## Verification
- TypeScript check and production webpack build passed.
- 60 age/seed selections produce 10 unique allowed questions, including both marked images.
- All 22 English question clips plus Korean picture instructions exist.
- Local integration: 29 assertions covering consent, cross-origin rejection, owner access, incomplete submission, invalid audio, recording upload, idempotency, resume, submit, late mutation rejection, local staff access, audio playback URL, private public-URL denial, review save/conflict, anonymous table access.
- Additional direct anonymous Storage download denied.
- Synthetic tone fixture; no real-child or physical-device microphone validation claimed.
- Mobile-width landing checked in browser. Production verification appended after deployment.

## Operational use
Send public link to guardian. Child enters reservation name and age band, practises microphone, answers ten questions, reviews and submits. Unknown answers are explicitly marked.
Staff search by child name, confirm name/age/reference, listen to each recording, note comprehension/vocabulary/sentence-building support, save and mark reviewed. Links can be refreshed if expired.
Do not use recordings beyond academy lesson preparation. For deletion requests, verify guardian and reference before removing corresponding objects and session.
