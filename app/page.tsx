import Link from "next/link";
import { getT } from "@/lib/lang";
import { getSettings } from "@/lib/services";
import { LangSwitch } from "@/components/LangSwitch";
import { Logo } from "@/components/Logo";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

export default async function Landing() {
  const [{ lang, d }, settings, session] = await Promise.all([getT(), getSettings(), auth()]);
  const L = d.landing;
  const steps = [
    [L.how1t, L.how1d],
    [L.how2t, L.how2d],
    [L.how3t, L.how3d],
    [L.how4t, L.how4d],
  ];
  return (
    <div>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <div className="flex items-center gap-3">
          <LangSwitch lang={lang} />
          <Link href={session ? "/dashboard" : "/login"} className="btn-ghost btn-sm">
            {session ? d.nav.dashboard : d.nav.login}
          </Link>
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-8 md:grid-cols-2 md:pt-16">
        <div>
          <h1 className="font-display text-4xl font-bold leading-tight tracking-tight md:text-6xl">{L.heroTitle}</h1>
          <p className="mt-5 max-w-xl text-lg text-muted">{L.heroSub}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/login" className="btn-primary px-6 py-3 text-base">
              {L.ctaParent}
            </Link>
            <Link href="/login" className="btn-ghost px-6 py-3 text-base">
              {L.ctaLogin}
            </Link>
          </div>
        </div>
        <div aria-hidden className="relative mx-auto aspect-square w-full max-w-md">
          <div className="absolute inset-6 rotate-3 rounded-[2.5rem] bg-brand" />
          <div className="absolute inset-6 -rotate-3 rounded-[2.5rem] border-2 border-ink bg-white p-8">
            <div className="flex h-full flex-col justify-between">
              <Logo className="text-3xl" />
              <div className="space-y-2">
                <div className="h-3 w-3/4 rounded-full bg-line" />
                <div className="h-3 w-1/2 rounded-full bg-line" />
              </div>
              <div className="flex items-end justify-between">
                <span className="font-mono text-xs text-muted">SNX-••••••••</span>
                <span className="grid h-16 w-16 grid-cols-4 gap-0.5">
                  {Array.from({ length: 16 }, (_, i) => (
                    <span key={i} className={(i * 7) % 3 ? "bg-ink" : "bg-transparent"} />
                  ))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-line bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="font-display text-3xl font-bold">{L.howTitle}</h2>
          <ol className="mt-8 grid gap-6 md:grid-cols-4">
            {steps.map(([title, desc], i) => (
              <li key={i} className="rounded-2xl bg-cream p-5">
                <span className="font-display text-3xl font-bold text-brand">{i + 1}</span>
                <h3 className="mt-2 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <h2 className="font-display text-3xl font-bold">{L.pricesTitle}</h2>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          <div className="card">
            <h3 className="h2">{L.tierWalk}</h3>
            <p className="mt-2 text-sm text-muted">{L.tierWalkD}</p>
          </div>
          <div className="card">
            <h3 className="h2">{L.tierCard}</h3>
            <p className="mt-2 text-sm text-muted">{L.tierCardD}</p>
          </div>
          <div className="card border-2 border-brand">
            <h3 className="h2">{L.tierSub}</h3>
            <p className="mt-3 font-display text-4xl font-bold">
              €{settings.monthlyPrice.toFixed(2)}
              <span className="ml-1 text-base font-normal text-muted">{L.perMonth}</span>
            </p>
            <p className="mt-2 text-sm text-muted">{L.tierSubD}</p>
          </div>
        </div>
        <p className="mt-6 text-sm text-muted">{L.skipNote}</p>
      </section>

      <footer className="border-t border-line bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-6 px-5 py-12 md:flex-row">
          <div>
            <Logo className="text-white" />
            <p className="mt-2 text-sm text-white/70">{L.visitD}</p>
          </div>
          <div className="text-sm text-white/80">
            <p className="font-semibold text-white">{L.visitTitle}</p>
            {settings.address && <p>{settings.address}</p>}
            <p>{lang === "bg" ? settings.opening_hours_bg : settings.opening_hours_en}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
