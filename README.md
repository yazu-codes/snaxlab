# SNAX Lab

Bakery platform: free membership cards, a monthly meal subscription for school kids, and the shop dashboard.

**Stack:** Next.js 15 (App Router, server actions) · Postgres · Drizzle ORM · Auth.js (email magic link + Google) · Tailwind 4. Bulgarian and English.

## What's in it

| Area | Who | What |
|---|---|---|
| Landing page `/` | everyone | How it works, the three price tiers, sign-up |
| My family | parents | Add kids (grade 1–8) and allergies, request a month, choose or skip meals until the cutoff, QR card |
| Counter | staff | Tap NFC card / scan QR → card valid, allergies, today's meal, "Collected", record card purchases, new adult cards, link physical cards |
| Kitchen | staff | Prep counts per item and per-child list with allergy flags, printable |
| Owner | owner | Daily menu (up to 6 options + default), menu items & prices, payments (cash confirmation), members, closed days, sales, settings, staff roles |

### Business rules

- **School days** = Mon–Fri minus days the owner closes in *Calendar*.
- **Subscription** = one per child per month, fixed monthly price (Settings). Joining mid-month is pro-rated by remaining school days. Payment is cash in the shop; the owner marks it paid. **Kids can only order once the month is paid.**
- If a pending payment is confirmed late, the period and amount are re-quoted from the next orderable day.
- **Cutoff:** meals for a day can be chosen until 19:00 (configurable) the day before.
- **Skip** before the cutoff → the subscription runs one school day longer (later months shift too, nothing is lost). Closing a day that's already paid does the same.
- **No choice by the cutoff** → the default meal, or the first option safe for the child's allergies. If no option is safe, the kitchen list flags it.
- Items containing a child's allergens are **hidden** from that child. Allergy data needs the parent's consent tick (GDPR special-category data).
- **Cards:** every member has a random `cardCode` (shown as QR) and an optional `nfcUid` for the physical chip. Neither holds personal data — only an ID.

## NFC reader

Use any USB NFC reader in **keyboard-emulation mode** (it "types" the card UID and Enter). The counter page keeps its input focused, so tapping a card looks it up. UIDs are normalised (spaces, colons, dashes removed, upper-case). The same field accepts a USB QR scanner, and Chrome/Android can scan QR with the camera.

## Local development

```bash
cp .env.example .env          # fill in DATABASE_URL, AUTH_SECRET, OWNER_EMAILS
npm install
npm run db:migrate            # apply migrations
npm run db:seed -- --demo     # allergens (+ sample menu with --demo)
npm run dev
```

Without `RESEND_API_KEY`, sign-in links are printed to the server log. Emails listed in `OWNER_EMAILS` become owners when they sign in; promote staff in *Settings → Staff accounts*.

Schema changes: edit `db/schema.ts`, then `npm run db:generate` and commit the new file in `drizzle/`.

Tests: `npm test` (date, pro-rating, skip/extension and cutoff rules).

## Deploying on Railway

1. **New project → Deploy from GitHub repo** → `yazu-codes/snaxlab`.
2. **Add → Database → PostgreSQL**.
3. On the web service, set variables:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `AUTH_SECRET` = output of `openssl rand -base64 32`
   - `AUTH_URL` = `https://snaxlab.bg`, `APP_URL` = `https://snaxlab.bg`, `AUTH_TRUST_HOST` = `true`
   - `OWNER_EMAILS` = your email
   - `RESEND_API_KEY`, `EMAIL_FROM` (verify `snaxlab.bg` in Resend first)
   - optional `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` (redirect URI: `https://snaxlab.bg/api/auth/callback/google`)
4. `npm start` applies migrations and seeds allergens on every deploy.
5. **Scheduled jobs:** add a second service from the same repo with start command `npm run cron`, the same `DATABASE_URL` / Resend / `APP_URL` variables, and **Cron Schedule** `*/10 * * * *`. It runs every 10 minutes and works out Sofia time itself (DST-safe):
   - after the reminder hour (17:00): one email to parents who haven't chosen tomorrow's meal;
   - after the cutoff (19:00): locks tomorrow and assigns defaults.
   The kitchen and counter screens also lock on demand, so the prep list is correct even if a cron run is missed. (Alternative: set `CRON_SECRET` and call `GET /api/cron` with `Authorization: Bearer <secret>` from any scheduler.)
6. **Custom domain:** Settings → Networking → add `snaxlab.bg`, then create the DNS records Railway shows.

## Branding

Colours and fonts are placeholder tokens at the top of `app/globals.css` (`--color-brand`, `--font-display`, …), and the wordmark is in `components/Logo.tsx`. Swap those when the brand assets are ready.
