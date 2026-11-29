# Memory Stack secure backend configuration

Follow these steps before distributing the APK to 1,000+ public / external users:

## 1. Database Migrations & Seed Order
Run these SQL files in order in your Supabase SQL Editor (or `supabase db push`):
1. `supabase/schema.sql`
2. `supabase/migrations/20260803_compiler_revision_upgrade.sql`
3. `supabase/migrations/20261130_multiuser_scale_and_google_auth.sql`
4. `supabase/seed_problem_catalog.sql`
5. `supabase/tests/compiler_revision_rls.sql` (verifies RLS policies, atomic RPCs, and nullable `source_code`)

## 2. Enable Google OAuth for Public External Testers (1,000+ Users)
> **Critical for testers outside one organization:** In Google Cloud Console, if your OAuth Consent Screen stays in **"Testing"** mode, Google strictly limits login to 100 manually added emails and blocks tester #101+ with `Error 403: access_denied`.
1. In **Google Cloud Console -> APIs & Services -> OAuth consent screen**:
   - Select **External** user type.
   - Add app name (`Memory Stack`), user support email, and privacy policy info (see `PRIVACY.md`).
   - Switch **Publishing status** to **In Production** (Supabase Google login requests only basic `openid`, `email`, and `profile` scopes, allowing any public Google account to sign in).
2. In **Google Cloud Console -> Credentials**, create a **Web application** OAuth 2.0 Client ID.
   - Add authorized redirect URI: `https://<YOUR_PROJECT_REF>.supabase.co/auth/v1/callback`
3. In **Supabase Dashboard -> Authentication -> Providers -> Google**, enable Google and paste your Web Client ID and Client Secret.
4. In **Supabase Dashboard -> Authentication -> URL Configuration -> Redirect URLs**, add:
   - `memorystack://auth/callback`
   - `memorystack://**`

## 3. Configure Email Auth for High Concurrency
- Supabase's default built-in email sender is capped at ~2–4 emails/hour.
- For 1,000+ public testers using Email Sign-Up, either configure **Custom SMTP** (e.g., Resend / Postmark / SES) in **Supabase -> Authentication -> Emails / SMTP Settings**, or rely primarily on **Continue with Google** (which has no email quota bottleneck).

## 4. Configure `.env` Before Building APK
Copy `.env.example` to `.env` (git-ignored) with your public project credentials:
```text
EXPO_PUBLIC_SUPABASE_URL=https://<YOUR_PROJECT_REF>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY>
```
Leave `EXPO_PUBLIC_APP_TIME_ZONE` unset so the app automatically schedules due dates in each tester's own local device timezone.

## 5. Supabase Edge Function Secrets (Server-Side Only)
Store every secret below using `supabase secrets set` (never place in `.env`):

```text
AI_PROVIDER=kimi
AI_BASE_URL=<Kimi OpenAI-compatible API base URL>
AI_API_KEY=<Kimi server API key>
AI_MODEL_GENERATOR=<Kimi coding model>
AI_MODEL_CLASSIFIER=<Kimi fast/cheap model>

# Optional fallback deployment profile
# AI_PROVIDER=deepseek
# AI_BASE_URL=<DeepSeek OpenAI-compatible API base URL>
# AI_API_KEY=<DeepSeek server API key>

JUDGE_PROVIDER=judge0
JUDGE_BASE_URL=<your managed or self-hosted Judge0 CE URL>
JUDGE_API_KEY=<Judge0 access token, if required>
JUDGE_LANG_PYTHON_ID=<Judge0 Python 3 language id>
JUDGE_LANG_CPP_ID=<Judge0 C++17 language id>
JUDGE_LANG_JAVA_ID=<Judge0 Java 17 language id>
MAX_SOURCE_CODE_CHARS=50000
MAX_COMPILER_OUTPUT_CHARS=4000
CATALOG_SYNC_SECRET=<random long secret>
APP_TIME_ZONE=Asia/Kolkata
```

Notes:
- For 1,000+ concurrent external users across diverse networks, ensure Supabase connection pooling (Supavisor transaction mode) is active and your Judge0 CE worker pool / AI tier is scaled for concurrent traffic.
- API keys and hidden test cases never ship inside the mobile APK; verified completions execute via the protected `complete_verified_revision` database RPC.
