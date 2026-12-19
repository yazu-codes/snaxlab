import "server-only";
import { db, schema as s } from "@/db";
import { addDays, formatDate, isSchoolDay, sofiaNow } from "./dates";
import { getClosedSet, getSettings, lockIfDue, parentsToRemind } from "./services";
import { sendEmail } from "./email";
import { t } from "./i18n";

/** Claim a (job, target) pair. Returns false if it already ran. */
async function claim(job: string, target: string) {
  const rows = await db.insert(s.jobRuns).values({ job, target }).onConflictDoNothing().returning();
  return rows.length === 1;
}

/**
 * Run every few minutes (Railway cron). Each step is idempotent:
 *  - after the reminder hour: email parents who haven't chosen tomorrow's meal
 *  - after the cutoff hour: lock tomorrow and assign default meals
 */
export async function runJobs() {
  const [settings, closed] = await Promise.all([getSettings(), getClosedSet()]);
  const now = sofiaNow();
  const tomorrow = addDays(now.date, 1);
  const log: string[] = [];

  if (now.hour >= settings.reminderHour && now.hour < settings.cutoffHour && isSchoolDay(tomorrow, closed)) {
    if (await claim("reminder", tomorrow)) {
      const list = await parentsToRemind(tomorrow);
      const base = process.env.APP_URL ?? "https://snaxlab.bg";
      for (const { parent, kids } of list) {
        if (!parent.email) continue;
        const d = t(parent.lang);
        await sendEmail({
          to: parent.email,
          subject: d.email.reminderSubject,
          text: `${d.email.reminderBody} ${kids.join(", ")} (${formatDate(tomorrow, parent.lang)}).\n${d.email.reminderDefault}\n\n${base}/dashboard/family`,
        }).catch((e) => log.push(`reminder failed for ${parent.email}: ${e}`));
      }
      log.push(`reminders sent: ${list.length}`);
    }
  }

  await lockIfDue();
  log.push(`lock check done at ${now.date} ${now.hour}:${String(now.minute).padStart(2, "0")}`);
  return log;
}
