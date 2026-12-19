import { desc } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { QR } from "@/components/QR";
import { ConfirmButton } from "@/components/ConfirmButton";
import { addReader, newPairCode, revoke } from "./actions";

export const dynamic = "force-dynamic";

export default async function Readers({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireRole("OWNER");
  const { lang, d } = await getT();
  const R = d.readers;
  const { show } = await searchParams;
  const rows = await db.select().from(s.readers).orderBy(desc(s.readers.createdAt));
  const h = await headers();
  const base = process.env.APP_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const fmt = (x: Date) =>
    x.toLocaleString(lang === "bg" ? "bg-BG" : "en-GB", { timeZone: "Europe/Sofia", dateStyle: "short", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="h1">{R.title}</h1>
        <p className="max-w-2xl text-sm text-muted">{R.hint}</p>
      </div>

      <section className="card max-w-2xl">
        <form action={addReader} className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label className="label">{R.name}</label>
            <input name="name" required placeholder={R.namePlaceholder} className="input" />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="canLink" defaultChecked />
            {R.canLink}
          </label>
          <button className="btn-primary">{R.create}</button>
        </form>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((r) => {
          const pending = r.pairCode && r.pairExpiresAt && r.pairExpiresAt > new Date();
          const status = r.revokedAt ? R.revoked : r.tokenHash ? R.paired : R.waiting;
          return (
            <section key={r.id} className={`card ${r.revokedAt ? "opacity-50" : ""} ${show === r.id ? "border-2 border-brand" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{r.name}</p>
                  <p className="text-xs text-muted">
                    {R.lastSeen}: {r.lastSeenAt ? fmt(r.lastSeenAt) : R.never}
                    {r.canLink ? ` · ${R.canLink}` : ""}
                  </p>
                </div>
                <span
                  className={`badge ${r.revokedAt ? "bg-cream text-muted" : r.tokenHash ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}
                >
                  {status}
                </span>
              </div>
              {pending && (
                <div className="mt-4 rounded-xl bg-cream p-4">
                  <p className="text-xs text-muted">{R.pairCode}</p>
                  <p className="font-mono text-2xl font-semibold tracking-widest">{r.pairCode}</p>
                  <p className="mt-1 text-xs text-muted">{R.pairValid}</p>
                  <div className="mt-3 flex flex-wrap gap-6">
                    <figure className="text-center">
                      <QR value={`snaxlab://pair?code=${r.pairCode}&server=${encodeURIComponent(base)}`} size={120} />
                      <figcaption className="mt-1 text-xs text-muted">{R.qrApp}</figcaption>
                    </figure>
                    <figure className="text-center">
                      <QR value={`${base}/reader?pair=${r.pairCode}`} size={120} />
                      <figcaption className="mt-1 text-xs text-muted">{R.qrWeb}</figcaption>
                    </figure>
                  </div>
                </div>
              )}
              {!r.revokedAt && (
                <div className="mt-4 flex gap-2">
                  <form action={newPairCode.bind(null, r.id)}>
                    <button className="btn-ghost btn-sm">{R.newCode}</button>
                  </form>
                  <form action={revoke.bind(null, r.id)}>
                    <ConfirmButton message={R.revokeConfirm} className="btn-ghost btn-sm text-red-700">
                      {R.revoke}
                    </ConfirmButton>
                  </form>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
