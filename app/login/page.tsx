import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, googleEnabled, passwordLoginEnabled } from "@/auth";
import { emailSignIn, googleSignIn, passwordSignIn } from "@/app/actions";
import { getT } from "@/lib/lang";
import { Logo } from "@/components/Logo";
import { LangSwitch } from "@/components/LangSwitch";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await auth()) redirect("/dashboard");
  const { lang, d } = await getT();
  const { error } = await searchParams;
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5">
      <div className="mb-6 flex w-full max-w-sm items-center justify-between">
        <Link href="/">
          <Logo />
        </Link>
        <LangSwitch lang={lang} />
      </div>
      <div className="card w-full max-w-sm">
        <h1 className="h1">{d.login.title}</h1>
        <p className="mt-1 text-sm text-muted">{d.login.sub}</p>
        <form action={emailSignIn} className="mt-5 space-y-3">
          <label className="label" htmlFor="email">
            {d.login.email}
          </label>
          <input id="email" name="email" type="email" required autoComplete="email" className="input" />
          <button className="btn-primary w-full">{d.login.send}</button>
        </form>
        {passwordLoginEnabled && (
          <details className="mt-5 border-t border-line pt-4" open={error === "password"}>
            <summary className="cursor-pointer text-sm text-muted">{d.login.adminTitle}</summary>
            <form action={passwordSignIn} className="mt-3 space-y-3">
              <input name="email" type="email" required autoComplete="username" placeholder={d.login.email} className="input" />
              <input
                name="password"
                type="password"
                required
                autoComplete="current-password"
                placeholder={d.login.password}
                className="input"
              />
              {error === "password" && <p className="text-sm text-red-700">{d.login.badPassword}</p>}
              <button className="btn-ghost w-full">{d.login.adminSignIn}</button>
            </form>
          </details>
        )}
        {googleEnabled && (
          <>
            <div className="my-4 flex items-center gap-3 text-xs text-muted">
              <span className="h-px flex-1 bg-line" />
              {d.login.or}
              <span className="h-px flex-1 bg-line" />
            </div>
            <form action={googleSignIn}>
              <button className="btn-ghost w-full">{d.login.google}</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
