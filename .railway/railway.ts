/**
 * SNAX Lab infrastructure on Railway — the single source of truth.
 *
 * Applied by setup-railway.bat (`railway config apply`). Don't change these
 * services in the Railway dashboard: the next run would put them back.
 *
 * Secrets (AUTH_SECRET, OWNER_EMAILS, RESEND_API_KEY, Google OAuth,
 * CRON_SECRET) are NOT in this file. setup-railway.bat sets them with
 * `railway variable set`, and they are listed under `variables.ignore` so
 * this file never overwrites or deletes them.
 */
import { defineRailway, empty, postgres, project, service } from "railway/iac";

/** Public domain of the website. Change here, then point DNS at Railway. */
const DOMAIN = "snaxlab.bg";
const APP_URL = `https://${DOMAIN}`;

/** Variables managed outside this file (by setup-railway.bat). */
const WEB_SECRETS = ["AUTH_SECRET", "OWNER_EMAILS", "RESEND_API_KEY", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "CRON_SECRET"];
const CRON_SECRETS = ["RESEND_API_KEY"];

export default defineRailway(() => {
  const db = postgres("Postgres"); // Railway's default name, so a DB added in the dashboard or by `railway add -d postgres` is the same one

  // No NODE_ENV here: Next sets it itself, and setting it at build time can
  // make the install skip devDependencies that `next build` needs.
  const shared = {
    TZ: "Europe/Sofia",
    DATABASE_URL: db.env.DATABASE_URL,
    APP_URL,
    EMAIL_FROM: `SNAX Lab <hello@${DOMAIN}>`,
  };

  // Code is uploaded by setup-railway.bat (`railway up`), so the
  // services have no git source and Railway needs no access to the repo.
  const web = service("web", {
    source: empty(),
    build: "npm run build",
    preDeploy: "npm run release", // migrations + seed allergens, before traffic switches
    start: "npm start",
    healthcheck: "/",
    healthcheckTimeout: 120,
    domains: [DOMAIN],
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5 },
    env: {
      ...shared,
      PORT: "8080", // the custom domain routes to 8080
      AUTH_TRUST_HOST: "true",
    },
  });

  // Reminder emails (17:00) and order lock + default meals (19:00).
  // Runs every 10 minutes and works out Sofia time itself.
  const cron = service("cron", {
    source: empty(),
    build: "echo 'cron: no build step'",
    start: "npm run cron",
    deploy: { cronSchedule: "*/10 * * * *", restartPolicyType: "NEVER" },
    env: shared,
  });

  return project("snaxlab", {
    resources: [db, web, cron],
    variables: {
      ignore: [...WEB_SECRETS.map((k) => `web/${k}`), ...CRON_SECRETS.map((k) => `cron/${k}`)],
    },
  });
});
