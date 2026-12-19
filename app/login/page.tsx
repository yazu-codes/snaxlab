import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, googleEnabled } from "@/auth";
import { emailSignIn, googleSignIn } from "@/app/actions";
import { getT } from "@/lib/lang";
import { Logo } from "@/components/Logo";
import { LangSwitch } from "@/components/LangSwitch";

export default async function Login() {
  if (await auth()) redirect("/dashboard");
  const { lang, d } = await getT();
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
