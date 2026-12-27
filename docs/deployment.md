# Deployment

The API runs on [Render](https://render.com/) and the website on [Vercel](https://vercel.com/). The database stays on Supabase. All three have a free plan that is enough for an early demo.

| Part | Host | Free plan limits (checked December 2026) |
|---|---|---|
| Website (`frontend/`) | Vercel Hobby | Personal, non-commercial use only |
| API (`backend/`) | Render, free web service in Singapore | 512 MB memory, 0.1 CPU, 750 hours and 5 GB of outbound traffic a month. Sleeps after 15 minutes without visitors and takes about a minute to wake. |
| Database | Supabase Free | Paused after about a week with little activity. Resume it from the Supabase dashboard. |

Render was chosen over Fly.io because the free service needs no payment card: at the limit it stops instead of charging. Fly.io stays awake, but its monthly free credit needs a card and usage beyond the credit is billed.

---

## 1. API on Render

[`render.yaml`](../render.yaml) describes the service, so only the secrets need to be entered.

1. Sign in at [dashboard.render.com](https://dashboard.render.com/) with GitHub.
2. Choose **New**, then **Blueprint**, and connect the `nepal-risk-portal` repository.
3. Fill in the three values it asks for:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Same as in `backend/.env` (the Session pooler string) |
   | `GEMINI_API_KEY` | Same as in `backend/.env` |
   | `CORS_ORIGINS` | `http://localhost:3000` for now; replaced in step 3 |

4. Apply the Blueprint and wait until the service is **Live**.
5. Open `https://YOUR-SERVICE.onrender.com/api/v1/health`. It should show `"status":"ok"`.

Each deployment runs `alembic upgrade head` against the database in `DATABASE_URL` before the new version starts.

## 2. Website on Vercel

1. Sign in at [vercel.com/new](https://vercel.com/new) with GitHub and import `nepal-risk-portal`.
2. Set **Root Directory** to `frontend`. Vercel detects Next.js.
3. Under **Environment Variables**, add `NEXT_PUBLIC_API_URL` with the value `https://YOUR-SERVICE.onrender.com/api/v1`.
4. Deploy, then copy the site's address.

`NEXT_PUBLIC_API_URL` is built into the site. After changing it, redeploy from the **Deployments** tab.

## 3. Connect the two

On Render, open the service's **Environment** page, set `CORS_ORIGINS` to the Vercel address, for example `https://nepal-risk-portal.vercel.app`, and save. Separate several addresses with commas. Vercel preview deployments have other addresses, so they cannot use the API unless they are added too.

## 4. Check it

1. The site shows "7 provinces". The first visit after a quiet period takes about a minute.
2. Drill down to a ward and open it. Rainfall and incidents load.
3. Generate a preparedness brief.

From then on, every merge to `main` redeploys both parts.

---

## 5. Admin page

Citizen reports are reviewed at `https://YOUR-SITE/admin`. The sign-in is off until a password is set.

1. On your computer, open a terminal in `backend` with the virtual environment active and run `python -m app.hash_password`. Choose a long password that you use nowhere else.
2. On Render, open the service's **Environment** page and add `ADMIN_PASSWORD_HASH` with the printed value. Save; the service restarts.
3. Open `/admin` on the site and sign in with the password, not the printed value.

To change the password, repeat the steps. This also ends every open session.

---

## Limits on AI usage

Anyone can call a public API, so the endpoints that use Gemini are limited. The values are in `render.yaml` (citizen reports have their own [limits](setup.md#environment-variables)):

- `AI_DAILY_LIMIT` (100): requests per UTC day for the whole site, counted in the `ai_usage` table so that restarts do not reset it.
- `AI_HOURLY_LIMIT_PER_CLIENT` (10): requests per hour from one address, kept in memory only.

One request can lead to several Gemini calls when a call has to be retried. A determined visitor can still use up the daily limit, which turns the AI brief off until the next day; the map keeps working. For a hard limit on cost, use a Gemini key from a project without billing, or set a monthly spend cap in Google AI Studio.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| "Could not load provinces: Failed to fetch" on the public site | `CORS_ORIGINS` does not match the site's address, or `NEXT_PUBLIC_API_URL` is wrong. |
| The health address returns an error | Check the logs on Render. Often the Supabase project is paused or `DATABASE_URL` is wrong. |
| The build fails at `alembic upgrade head` | Same database causes as above. |
| The AI brief says the limit is reached | Raise the limits in `render.yaml`, or wait until the next UTC day. |
