"use client";
import { useActionState } from "react";
import Link from "next/link";
import type { Dict } from "@/lib/i18n";
import { demoFamily, type DemoState } from "./actions";

export function DemoButton({ d, demoParentId }: { d: Dict; demoParentId: string | null }) {
  const A = d.admin;
  const [state, action, pending] = useActionState<DemoState, FormData>(demoFamily, null);
  return (
    <section className="card border-dashed">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="h2">{A.demoTitle}</h2>
          <p className="text-sm text-muted">{A.demoHint}</p>
        </div>
        <form action={action} className="flex gap-2">
          <button name="mode" value="create" className="btn-primary" disabled={pending}>
            {pending ? "…" : demoParentId ? A.demoRecreate : A.demoCreate}
          </button>
          {demoParentId && (
            <button
              name="mode"
              value="remove"
              className="btn-ghost"
              disabled={pending}
              onClick={(e) => {
                if (!confirm(A.demoRemoveConfirm)) e.preventDefault();
              }}
            >
              {A.demoRemove}
            </button>
          )}
        </form>
      </div>
      {state?.error && <p className="mt-3 text-sm text-red-700">{state.error}</p>}
      {state?.removed && <p className="mt-3 text-sm text-green-700">{A.demoRemoved}</p>}
      {state?.ok && (
        <div className="mt-4 space-y-3 rounded-xl bg-green-50 p-4 text-sm text-green-950">
          {state.notes?.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <p>
            <strong>{state.email}</strong> · {d.login.password}:{" "}
            <span className="select-all rounded bg-white px-2 py-0.5 font-mono">{state.password}</span>
          </p>
          <div className="grid gap-2 md:grid-cols-3">
            {state.lines?.map((l) => (
              <pre key={l} className="whitespace-pre-wrap rounded-lg bg-white p-3 font-sans text-xs leading-relaxed">
                {l}
              </pre>
            ))}
          </div>
          {demoParentId && (
            <Link className="underline" href={`/dashboard/owner/parents/${demoParentId}`}>
              {d.family.open} →
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
