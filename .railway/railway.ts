/**
 * SNAX Lab infrastructure on Railway — the single source of truth.
 *
 * Applied by setup-railway.bat (`railway config apply`). Don't change these
 * services in the Railway dashboard: the next run would put them back.
 *
 * Secrets (AUTH_SECRET, OWNER_EMAILS, ADMIN_PASSWORD_HASH, RESEND_API_KEY, Google OAuth,
 * CRON_SECRET) are NOT in this file. setup-railway.bat sets them with
 * `railway variable set`, and they are listed under `variables.ignore` so
 * this file never overwrites or deletes them.
 */
import { defineRailway, empty, postgres, project, service } from "railway/iac";

/**
 * The site runs on its Railway address (*.up.railway.app) for now.
 * setup-railway.bat creates that address. A custom domain (snaxlab.bg) can be
 * added later in the dashboard. Railway IaC can't register custom domains.
 */

/** Variables managed outside this file (by setup-railway.bat). */
const WEB_SECRETS = ["AUTH_SECRET", "OWNER_EMAILS", "ADMIN_PASSWORD_HASH", "RESEND_API_KEY", "AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET", "CRON_SECRET"];
const CRON_SECRETS = ["RESEND_API_KEY"];

export default defineRailway(() => {
  const db = postgres("Postgres"); // Railway's default name, so a DB added in the dashboard or by `railway add -d postgres` is the same one

  // No NODE_ENV here: Next sets it itself, and setting it at build time can
  // make the install skip devDependencies that `next build` needs.
  const shared = {
    TZ: "Europe/Sofia",
    DATABASE_URL: db.env.DATABASE_URL,
    // Resend's shared test sender until a domain is verified in Resend.
    EMAIL_FROM: "SNAX Lab <onboarding@resend.dev>",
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
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5 },
    env: {
      ...shared,
      APP_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}", // this service's own Railway address
      PORT: "8080", // the Railway address routes to 8080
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
    env: {
      ...shared,
      APP_URL: `https://${web.env.RAILWAY_PUBLIC_DOMAIN}`, // links in reminder emails
    },
  });

  return project("snaxlab", {
    resources: [db, web, cron],
    variables: {
      ignore: [...WEB_SECRETS.map((k) => `web/${k}`), ...CRON_SECRETS.map((k) => `cron/${k}`)],
    },
  });
});
