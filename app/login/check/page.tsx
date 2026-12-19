import Link from "next/link";
import { getT } from "@/lib/lang";
import { Logo } from "@/components/Logo";

export default async function Check() {
  const { d } = await getT();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 text-center">
      <Link href="/" className="mb-6">
        <Logo />
      </Link>
      <div className="card max-w-sm">
        <h1 className="h1">{d.login.checkTitle}</h1>
        <p className="mt-2 text-sm text-muted">{d.login.checkSub}</p>
      </div>
    </div>
  );
}
