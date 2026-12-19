"use client";
import { useActionState } from "react";
import type { Dict } from "@/lib/i18n";
import { setParentPassword } from "../actions";

/** Owner sets/generates a parent's password; a generated one is shown exactly once. */
export function SetPasswordForm({ parentId, d }: { parentId: string; d: Dict }) {
  const A = d.admin;
  const [state, action, pending] = useActionState(setParentPassword.bind(null, parentId), null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input name="password" type="password" minLength={8} autoComplete="new-password" placeholder={d.profile.next} className="input flex-1" />
        <button className="btn-ghost" disabled={pending}>
          {A.setPassword}
        </button>
        <button name="generate" value="1" className="btn-ghost" disabled={pending}>
          {A.generate}
        </button>
      </div>
      {state?.error === "short" && <p className="text-sm text-red-700">{A.passwordShort}</p>}
      {state?.password && (
        <div className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-900">
          {A.newPasswordShown}
          <p className="mt-1 select-all font-mono text-lg">{state.password}</p>
        </div>
      )}
    </form>
  );
}
