# SNAX Lab

Bakery platform: free membership cards, a monthly meal subscription for school kids, and the shop dashboard.

**Stack:** Next.js 15 (App Router, server actions) · Postgres · Drizzle ORM · Auth.js (email magic link + Google) · Tailwind 4. Bulgarian and English.

## What's in it

| Area | Who | What |
|---|---|---|
| Landing page `/` | everyone | How it works, the three price tiers, sign-up |
| My family | parents | Add kids (grade 1–8) and allergies, request a month, choose or skip meals until the cutoff, QR card |
| NFC reader app `/reader` | counter tablet | Android + Chrome: tap card → green/red + beep, today's meal, mark collected, link new cards |
| Counter | staff | Tap NFC card / scan QR → card valid, allergies, today's meal, "Collected", record card purchases, new adult cards, link physical cards |
| Kitchen | staff | Prep counts per item and per-child list with allergy flags, printable |
| Owner | owner | Daily menu (up to 6 options + default), menu items & prices, payments (cash confirmation), members, closed days, sales, settings, staff roles |
| Parents (owner) | owner | Create/edit/delete parents, set or generate their password, open their family view; per child: name, grade, allergies, preferences, favourites, move to another parent, active, new QR / unlink NFC, delete; subscriptions create/edit/delete; meal history and card purchases; meals can be changed after the cutoff |
| Profile | everyone | Name, phone, language, own password (set / change / remove) |

### Business rules

- **School days** = Mon–Fri minus days the owner closes in *Calendar*.
- **Subscription** = one per child per month, fixed monthly price (Settings). Joining mid-month is pro-rated by remaining school days. Payment is cash in the shop; the owner marks it paid. **Kids can only order once the month is paid.**
- If a pending payment is confirmed late, the period and amount are re-quoted from the next orderable day.
- **Cutoff:** meals for a day can be chosen until 19:00 (configurable) the day before.
- **Skip** before the cutoff → the subscription runs one school day longer (later months shift too, nothing is lost). Closing a day that's already paid does the same.
- **No choice by the cutoff** → a favourite item of the child that's on the menu and safe, else the default meal, else the first safe option. If no option is safe, the kitchen list flags it.
- Items containing a child's allergens are **hidden** from that child. Allergy data needs the parent's consent tick (GDPR special-category data).
- **Cards:** every member has a random `cardCode` (shown as QR) and an optional `nfcUid` for the physical chip. Neither holds personal data — only an ID.

## NFC reader app (`/reader`)

The card reader runs on an **Android phone or tablet in Chrome**, using Chrome's built-in NFC (Web NFC). No extra hardware is needed. iPhones and desktop browsers can't do this, and the page tells you so.

**Cards:** NTAG213/215/216. The reader uses the chip's serial number (e.g. `04:A2:3F:…`, stored as `04A23F…`). Nothing is written to the card.

**Pairing a device**
1. Owner → *NFC readers* → enter a name ("Counter tablet") → *Add reader*. A QR code and an 8-letter code appear, valid for 15 minutes and usable once.
2. On the tablet, scan the QR with the camera and open it in Chrome, or go to `https://snaxlab.bg/reader` and type the code.
3. Optional: Chrome menu → *Add to Home screen*. It then opens full-screen like an app.
4. Tap **Start reading** and allow NFC. The screen stays awake.

**At the counter**
- Tap a card: the screen turns **green** with a high beep when the card is valid. It shows the name, grade, allergies and today's meal. Press *Hand over* to mark the meal collected.
- The screen turns **red** with a low buzz for an unknown or inactive card, or if today's meal was already collected (with the time).
- After 20 seconds it returns to "Tap a card". The same card is ignored for 2.5 s, so a long tap doesn't register twice.
- **Link a new card:** search a name, pick the person, tap the blank card. A card that already belongs to someone else is refused.

**Security:** each device gets its own random token. Only its hash is stored, and the token is sent as `Authorization: Bearer rdr_…`. A device can only look up a tapped card, mark a meal collected and (if allowed) link cards. It can't list members, see parents or touch payments. *Revoke* cuts a device off instantly. *New pairing code* also invalidates the current device.

**API** (all `Authorization: Bearer <token>` except pairing):

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/api/reader/pair` | `{ code }` | `{ token, name, canLink }` |
| GET | `/api/reader/me` | | `{ name, canLink }` |
| POST | `/api/reader/lookup` | `{ uid }` | member, allergies, today's meal |
| POST | `/api/reader/collect` | `{ orderId, memberId }` | updated result |
| GET | `/api/reader/search?q=` | | members (needs link permission) |
| POST | `/api/reader/link` | `{ memberId, uid }` | `{ ok, error? }` |

The web *Counter* page in the dashboard still works too. It accepts a USB keyboard-mode reader or QR scanner, and it looks up both the NFC serial and the QR card code. Note that some USB readers type the UID in a different format (decimal or reversed byte order). If you mix USB readers with the tablet, link cards with the same kind of device you'll read them with.

## Android app (SNAX Reader APK)

The native app lives in `android/` (Kotlin, no third-party libraries). It reads the card's chip UID with Android NFC reader mode, which works with NTAG and other ISO 14443 cards on Xiaomi/HyperOS and other phones. It talks to the same `/api/reader/*` endpoints as the web reader, and the features are the same: green/red screen with tone and vibration, today's meal and allergies, mark collected, link new cards, BG/EN.

**Build:** every push that touches `android/` runs *Actions → Android reader APK*. Download `snax-reader-apk` from the run's *Artifacts* (a zip containing the APK).

**Signing:** add repo secrets `SNAX_KEYSTORE_B64` (base64 of a `.jks`) and `SNAX_KEYSTORE_PASSWORD` (alias `snaxreader`). Without them, each build is signed with a throwaway debug key, and you must uninstall the old app before installing a newer one.

**Installing on Xiaomi:**
1. Copy the APK to the phone and open it. Allow *Install unknown apps* for the file manager or browser. If HyperOS shows a security scan, tap *Continue installation*.
2. *Settings → Connection & sharing → NFC*: on.
3. Open **SNAX Reader**, then type the 8-letter code from *Owner → NFC readers*. Or scan the "Android app" QR with the Xiaomi Scanner and open the link with SNAX Reader. The server address defaults to `https://snaxlab.bg` and can be changed on the pairing screen.
4. Recommended: *Settings → Apps → SNAX Reader → Battery saver → No restrictions*. The app keeps the screen on while it's open.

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

Everything is in the repo:

- **`.railway/railway.ts`** declares the infrastructure (Railway Infrastructure as Code): the `Postgres` database, the `web` service (build, migrations before each deploy, healthcheck, port 8080 on its `*.up.railway.app` address) and the `cron` service (every 10 minutes: 17:00 reminders, 19:00 lock).
- **`setup-railway.bat`** (Windows) does the whole setup and deploy. Double-click it, or run it from a terminal in the project folder. It is safe to run again, and each run:
  1. checks Node.js 22+ and installs or updates the Railway CLI (5.42.1+ needed for IaC);
  2. signs you in to Railway in the browser if needed;
  3. finds the `snaxlab` project, or creates it;
  4. checks the services `Postgres`, `web` and `cron`, and creates any that are missing;
  5. runs `railway config apply` to set build/start commands, the cron schedule and variables. It refuses destructive changes;
  6. sets secrets only if missing: `AUTH_SECRET` (generated), `OWNER_EMAILS` (asked), `ADMIN_PASSWORD_HASH` (asks for the admin password and stores only its scrypt hash) and `RESEND_API_KEY` (asked, optional);
  7. adds a `*.up.railway.app` address;
  8. checks that `Postgres` is healthy and redeploys it if it's missing, crashed or failed;
  9. deploys `web` with build logs and waits until it's live (migrations + healthcheck). If the deploy fails because the database is unreachable, it repairs `Postgres` and retries once; otherwise it prints the last log lines. Then it deploys `cron`.

Migrations never hang: each database connection times out after 10 s, and the pre-deploy step retries for about 2 minutes before failing with `DATABASE UNREACHABLE`.

The site runs on its Railway address for now. To add `snaxlab.bg` later, add it in the dashboard (web → Settings → Networking), set your DNS, and verify the domain in Resend so `EMAIL_FROM` can use it. Railway IaC can't register custom domains.

Secrets are never written to the repo. `.railway/railway.ts` lists them under `variables.ignore`, so applying it never overwrites them. To change one later, use `railway variable set KEY=value --service web` or the dashboard.

Optional extras (set them with `railway variable set … --service web`): `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` for Google sign-in (redirect URI `https://snaxlab.bg/api/auth/callback/google`), and `CRON_SECRET` to enable `GET /api/cron`.

**Admin password:** the owner emails can also sign in with a password (*Login → Admin sign-in with password*). It works for `OWNER_EMAILS` only, and locks out for 15 minutes after 5 wrong tries. To change the password: `railway variable delete ADMIN_PASSWORD_HASH --service web`, then run `setup-railway.bat` again. Parents and staff keep using email links (or Google).

Without Resend, sign-in links are printed in the web service logs (`railway logs --service web`).

## Demo data

`demo-data.bat` (after `setup-railway.bat`) creates a demo family on Railway: parent `demo.parent@snaxlab.test` (password printed) with three children. Мила has a gluten allergy and a paid subscription with meals chosen; Борис has milk and eggs allergies and a payment pending; Ема has no allergies, no subscription and one card purchase. It adds demo menu items and daily menus only if the menu is empty. Running it again replaces the family; `demo-data.bat remove` deletes it. Locally: `npm run demo` / `npm run demo -- --remove`.

It connects through Postgres' public address if it has one; otherwise it runs inside the web service with `railway ssh`.

## Branding

Colours and fonts are placeholder tokens at the top of `app/globals.css` (`--color-brand`, `--font-display`, …), and the wordmark is in `components/Logo.tsx`. Swap those when the brand assets are ready.
