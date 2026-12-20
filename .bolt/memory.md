# Project memory

## Product intent & audience

- Dutch-language control panel for an AI video generator; frontend-only (Vite + React + Tailwind), deployed as static files on Netlify.
- External pieces: a user-configured Supabase project (data store, storage) and a separate Colab-notebook worker that processes jobs — both outside this codebase; the worker must not be built.
- Audience: a single technical user/creator configuring their own Supabase credentials in-app.
- Four always-visible tabs: Nieuwe video (rich job submit), Jobs (polled list with inline plan editor + video playback), Viral reeks (plans/requests, "fase 3" UI), YouTube (status card + uploads list, no OAuth). The former "Direct klaarzetten voor productie" toggle has been removed.
- Features: per-job settings (duration, format incl. custom, description, scene length, up to 4 characters with optional client-resized photo uploads to a `refs` storage bucket, theme, quality, seed, negative prompt), plan-first or direct-generate mode, editable plan approval flow, job actions (retry, cancel, duplicate, delete), and localStorage form templates (photos excluded).

## Brand personality & voice

- Fully Dutch UI; terse, practical, reassuring tone.
- Fixed Dutch strings: "Vul eerst de instellingen in.", "In de wachtrij gezet.", "Controleer je key", "Deze functie is nog niet geactiveerd (fase 3)", "Langere scenes kunnen minder stabiel worden", "Beschrijf de hele video", "Goedkeuren en genereren", "Nieuw plan", "Opnieuw", "Annuleer", "Dupliceer", "Verwijder", Colab-notebook note about it needing to stay open.

## Visual design & UX direction

- Mobile-first layout, light/dark mode toggle (top-right).
- Collapsible settings panel pinned to top of page with "Verbind-test" button showing OK/error feedback; labels "Supabase Project URL" / "Supabase key".
- Status badges for all job states (plan_requested, planning, plan_ready, queued, running, "running k/n", done, error, cancelled); progress bar for "running k/n"; inline `<video controls>` plus download link for finished videos.
- Nieuwe video form: format presets 9:16/16:9/1:1 + "Eigen" with width/height inputs (multiples of 32, 256–1024, warning above 864 per side); scene_seconds select Auto/4/8/12/16/20/30 with warning above 12; up to 4 character cards (name, optional description + photo); seed with random button; mode radio defaulting to "Eerst plan laten maken"; live estimate "ongeveer N*3 tot N*10 min" where N = ceil(seconds/4).
- Plan editor (plan_ready jobs): inline editable scene list (seconds/prompt/camera), add/remove/merge scenes, live sum-vs-requested difference display, approval blocked until sums match.
- In-page confirmation dialog for delete — never `window.confirm`.
- Defensive UX: disable submit against double-click, truncated script previews (80 chars), empty-state text, warnings above 30s runtime, hint ~4s per clip.
- Keep codebase small: few files, compact modules (connection logic, settings panel, plan editor, tabs).

## Decisions, constraints & rationale

- All HTTP via `fetch` to `{url}/rest/v1/...` with `apikey` header; `Authorization: Bearer` only for keys starting with "eyJ", never for "sb_publishable_" keys — user explicitly requires this rule kept.
- Character photos: resized client-side to max 768px via canvas (JPEG 0.85), POST to `{url}/storage/v1/object/refs/{random}.jpg` (same header rules, Content-Type image/jpeg), public URL `{url}/storage/v1/object/public/refs/{random}.jpg` stored. Bucket must exist and be publicly readable; upload failure is non-blocking.
- Job POST: `{"status":..., "params":{...}}` with status "plan_requested" (plan mode, default) or "queued" (direct). Params include `ar` ("custom" for Eigen), width/height, `scene_seconds` ("auto" or number), `characters:[{name,description,photo_url}]`, derived `chars` string (names+descriptions joined), optional `script` (one scene per line, direct mode only).
- Plan flow: approval PATCH `{"plan":<edited>,"status":"queued"}`; "Nieuw plan" PATCH `{"status":"plan_requested","plan":null}`; retry PATCH `{"status":"queued","error":null,"video_url":null}`; cancel PATCH `{"status":"cancelled"}`; delete DELETE with `id=eq.{id}`. "Dupliceer" prefills the form (including characters, without photos).
- Credentials stored in localStorage wrapped in try/catch; templates likewise (no photos); no secrets in code; no auth, payments, DB integration, analytics, or extra dependencies. (`@/` alias, lucide-react, hooks per `.bolt/prompt`.)
- Render server data safely — never `innerHTML` with raw server text.
- Jobs poll: GET ordered `id.desc`, limit 15, every 6 seconds.
- Edge cases handled: network errors, 401/403 → "Controleer je key", missing tables (404 → "fase 3" message; viral proposals insert `{kind:"viral_plan"}` into `requests`), empty lists, very long text.
- TypeScript narrowing: loader logic written with explicit narrowing due to union-inference issues (noted during build).

## Open questions & assumptions

- Assumed exact schema: `jobs` (id, status, params jsonb, plan jsonb, video_url, error), `plans`, `requests`, `uploads`, `settings` row id=1 for YouTube link status.
- Assumed `requests` table exists for the viral-plan flow even though `plans` may not.
- Assumed the `refs` storage bucket exists and is publicly readable; not verified.
- Plan shape `job.plan = {title, improved_prompt, scenes:[{n, seconds, prompt, camera, characters:[names]}]}` is an assumption of the worker's output; editing semantics (e.g. merging) not confirmed against the worker.
- YouTube tab shows link status read-only; actual OAuth/linking flow is out of scope — future phases may need it.
- "running k/n" implies the worker reports progress; progress semantics not confirmed.