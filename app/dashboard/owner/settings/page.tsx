import { inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { getSettings } from "@/lib/services";
import { Flash } from "@/components/Flash";
import { saveSettings, setUserRole } from "../actions";

export default async function Settings({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireRole("OWNER");
  const { d } = await getT();
  const O = d.owner;
  const sp = await searchParams;
  const [settings, staff] = await Promise.all([
    getSettings(),
    db.select().from(s.users).where(inArray(s.users.role, ["STAFF", "OWNER"])),
  ]);
  return (
    <div className="space-y-6">
      <h1 className="h1">{O.settingsTitle}</h1>
      {sp.saved && <Flash kind="ok">✓</Flash>}
      {sp.error === "nouser" && <Flash kind="error">{O.staffHint}</Flash>}
      {sp.error === "self" && <Flash kind="error">You can&apos;t remove your own owner role.</Flash>}

      <section className="card max-w-2xl">
        <form action={saveSettings} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">{O.monthlyPrice}</label>
              <input name="monthly_price" type="number" step="0.01" min="0" defaultValue={settings.monthly_price} className="input" />
            </div>
            <div>
              <label className="label">{O.cutoffHour}</label>
              <input name="cutoff_hour" type="number" min="0" max="23" defaultValue={settings.cutoff_hour} className="input" />
            </div>
            <div>
              <label className="label">{O.reminderHour}</label>
              <input name="reminder_hour" type="number" min="0" max="23" defaultValue={settings.reminder_hour} className="input" />
            </div>
          </div>
          <div>
            <label className="label">{O.address}</label>
            <input name="address" defaultValue={settings.address} className="input" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">{O.hoursBg}</label>
              <input name="opening_hours_bg" defaultValue={settings.opening_hours_bg} className="input" />
            </div>
            <div>
              <label className="label">{O.hoursEn}</label>
              <input name="opening_hours_en" defaultValue={settings.opening_hours_en} className="input" />
            </div>
          </div>
          <button className="btn-primary">{d.common.save}</button>
        </form>
      </section>

      <section className="card max-w-2xl">
        <h2 className="h2">{O.staffTitle}</h2>
        <p className="text-sm text-muted">{O.staffHint}</p>
        <ul className="mt-3 divide-y divide-line text-sm">
          {staff.map((u) => (
            <li key={u.id} className="flex justify-between py-2">
              <span>{u.email}</span>
              <span className="badge bg-cream text-muted">{u.role}</span>
            </li>
          ))}
        </ul>
        <form action={setUserRole} className="mt-4 flex flex-wrap gap-2">
          <input name="email" type="email" required placeholder="email" className="input flex-1" />
          <select name="role" className="input w-auto">
            <option value="STAFF">STAFF</option>
            <option value="OWNER">OWNER</option>
            <option value="PARENT">PARENT</option>
          </select>
          <button className="btn-ghost">{d.common.save}</button>
        </form>
      </section>
    </div>
  );
}
