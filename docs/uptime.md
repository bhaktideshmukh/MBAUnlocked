# External Uptime Monitoring Setup (UptimeRobot Free Tier)

This runbook lists the exact settings to monitor MBAUnlocked availability after deploy. No credentials or paid features are required.

## 1. Create an UptimeRobot Account
1. Sign up at [https://uptimerobot.com](https://uptimerobot.com) (Free plan: 5-minute check interval, up to 50 monitors).
2. Add your alert email under **My Settings → Alert Contacts → Add Alert Contact** (`<ALERT_EMAIL>` placeholder — replace with the maintainer's email).

## 2. Monitors to Create

### Monitor A — API & Database Health Check
- **Monitor Type:** `Keyword` (or `HTTP(s)` if you prefer status-only)
- **Friendly Name:** `MBAUnlocked - API Health`
- **URL:** `https://mba-unlocked.vercel.app/api/health`
- **Monitoring Interval:** `5 minutes` (Free tier minimum)
- **HTTP Method:** `GET`
- **Expected HTTP Status:** `200 OK` *(endpoint returns `503` with `"status":"degraded"` when the DB check fails or times out after 3 s)*
- **Keyword (if using Keyword type):** `"status":"ok"` — alert when **Not Exists**
- **Request Timeout:** `15 seconds`
- **Alert Contact:** `<ALERT_EMAIL>`

### Monitor B — Live SSR Transcripts Page
- **Monitor Type:** `Keyword`
- **Friendly Name:** `MBAUnlocked - IIMA Transcripts`
- **URL:** `https://mba-unlocked.vercel.app/colleges/iima/transcripts`
- **Monitoring Interval:** `5 minutes`
- **HTTP Method:** `GET`
- **Expected HTTP Status:** `200 OK`
- **Keyword:** `IIM Ahmedabad` — alert when **Not Exists**
- **Request Timeout:** `15 seconds`
- **Alert Contact:** `<ALERT_EMAIL>`

## 3. What Alerts Indicate
- **Monitor A down (503 / timeout / missing `"status":"ok"`):** Vercel runtime is reachable, but the PostgreSQL check (`SELECT 1`) failed or timed out — check Supabase project status, pooler connectivity, and Sentry/Vercel logs.
- **Monitor B down (500 / timeout / missing `IIM Ahmedabad`):** SSR or Prisma query error on public transcript pages — correlate the Vercel response header `x-request-id` with Sentry and Vercel runtime logs.
