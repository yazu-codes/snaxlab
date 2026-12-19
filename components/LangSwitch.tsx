import { setLang } from "@/app/actions";
import type { Lang } from "@/lib/i18n";

export function LangSwitch({ lang }: { lang: Lang }) {
  return (
    <div className="flex overflow-hidden rounded-lg border border-line text-xs">
      {(["bg", "en"] as const).map((l) => (
        <form key={l} action={setLang.bind(null, l)}>
          <button
            className={`px-2 py-1 uppercase ${l === lang ? "bg-ink text-white" : "bg-white text-muted hover:text-ink"}`}
            aria-pressed={l === lang}
          >
            {l}
          </button>
        </form>
      ))}
    </div>
  );
}
