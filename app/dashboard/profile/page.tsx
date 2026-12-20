import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { Flash } from "@/components/Flash";
import { removeOwnPassword, saveProfile, setOwnPassword } from "./actions";
import { doSignOut } from "@/app/actions";

export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; pw?: string; error?: string }>;
}) {
  const me = await requireUser();
  const { d } = await getT();
  const P = d.profile;
  const sp = await searchParams;
  const [u] = await db.select().from(s.users).where(eq(s.users.id, me.id));
  const hasPw = Boolean(u?.passwordHash);
  return (
    <div className="max-w-xl space-y-6">
      <h1 className="h1">{P.title}</h1>
      {sp.saved && <Flash kind="ok">{d.admin.saved}</Flash>}
      {sp.pw === "1" && <Flash kind="ok">{P.passwordSaved}</Flash>}
      {sp.error === "current" && <Flash kind="error">{P.wrongCurrent}</Flash>}
      {sp.error === "short" && <Flash kind="error">{P.tooShort}</Flash>}

      <section className="card">
        <p className="mb-3 text-sm text-muted">{u?.email}</p>
        <form action={saveProfile} className="space-y-3">
          <div>
            <label className="label">{P.name}</label>
            <input name="name" defaultValue={u?.name ?? ""} className="input" maxLength={80} />
          </div>
          <div>
            <label className="label">{P.phone}</label>
            <input name="phone" defaultValue={u?.phone ?? ""} className="input" maxLength={40} />
          </div>
          <div>
            <label className="label">{P.language}</label>
            <select name="lang" defaultValue={u?.lang ?? "bg"} className="input">
              <option value="bg">Български</option>
              <option value="en">English</option>
            </select>
          </div>
          <button className="btn-primary">{P.save}</button>
        </form>
      </section>

      <section className="card">
        <h2 className="h2">{P.passwordTitle}</h2>
        <p className="mt-1 text-sm text-muted">{P.passwordHint}</p>
        <form action={setOwnPassword} className="mt-3 space-y-3">
          <input type="text" name="username" autoComplete="username" defaultValue={u?.email ?? ""} hidden readOnly />
          {hasPw && (
            <input name="current" type="password" required autoComplete="current-password" placeholder={P.current} className="input" />
          )}
          <input name="next" type="password" required minLength={8} autoComplete="new-password" placeholder={P.next} className="input" />
          <button className="btn-primary">{P.setPassword}</button>
        </form>
        {hasPw && (
          <form action={removeOwnPassword} className="mt-4 flex gap-2 border-t border-line pt-4">
            <input name="current" type="password" required autoComplete="current-password" placeholder={P.current} className="input" />
            <button className="btn-ghost whitespace-nowrap">{P.removePassword}</button>
          </form>
        )}
      </section>

      <form action={doSignOut}>
        <button className="btn-ghost w-full">{d.parent.signOut}</button>
      </form>
    </div>
  );
}
