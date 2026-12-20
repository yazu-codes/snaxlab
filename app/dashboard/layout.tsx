import Link from "next/link";
import { requireUser } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { doSignOut } from "@/app/actions";
import { Logo } from "@/components/Logo";
import { LangSwitch } from "@/components/LangSwitch";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const { lang, d } = await getT();
  const n = d.nav;
  const links: [string, string][] = [];
  if (user.role === "PARENT" || user.role === "OWNER") links.push(["/dashboard/family", n.family]);
  if (user.role === "OWNER") links.push(["/dashboard/owner/parents", n.parents]);
  if (user.role === "STAFF" || user.role === "OWNER")
    links.push(["/dashboard/counter", n.counter], ["/dashboard/kitchen", n.kitchen]);
  links.push(["/dashboard/profile", n.profile]);
  if (user.role === "OWNER")
    links.push(
      ["/dashboard/owner/daily", n.daily],
      ["/dashboard/owner/menu", n.menu],
      ["/dashboard/owner/payments", n.payments],
      ["/dashboard/owner/members", n.members],
      ["/dashboard/owner/calendar", n.calendar],
      ["/dashboard/owner/sales", n.sales],
      ["/dashboard/owner/readers", n.readers],
      ["/dashboard/owner/settings", n.settings],
    );
  // Parents get a minimal header: logo (home), language, profile. Nothing else.
  if (user.role === "PARENT") {
    return (
      <div className="min-h-screen">
        <header className="no-print border-b border-line bg-white">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
            <Link href="/dashboard/family" aria-label={n.family}>
              <Logo />
            </Link>
            <div className="flex items-center gap-2 text-sm">
              <LangSwitch lang={lang} />
              <Link href="/dashboard/profile" className="btn-ghost btn-sm">
                {n.profile}
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-2xl px-4 py-6">{children}</main>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="no-print border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3">
          <Link href="/dashboard">
            <Logo />
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <Link href="/dashboard/profile" className="hidden text-muted hover:text-ink sm:inline">
              {user.email}
            </Link>
            <LangSwitch lang={lang} />
            <form action={doSignOut}>
              <button className="btn-ghost btn-sm">{n.signOut}</button>
            </form>
          </div>
        </div>
        {links.length > 1 && (
          <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-5 pb-2 text-sm">
            {links.map(([href, label]) => (
              <Link key={href} href={href} className="whitespace-nowrap rounded-lg px-3 py-1.5 text-muted hover:bg-cream hover:text-ink">
                {label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
    </div>
  );
}
