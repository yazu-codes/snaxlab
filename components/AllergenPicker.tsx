import type { Lang } from "@/lib/i18n";

type A = { id: string; nameBg: string; nameEn: string };

export function AllergenPicker({
  all,
  selected = [],
  lang,
  name = "allergen",
}: {
  all: A[];
  selected?: string[];
  lang: Lang;
  name?: string;
}) {
  const label = (a: A) => (lang === "bg" ? a.nameBg : a.nameEn);
  const sorted = [...all].sort((x, y) => label(x).localeCompare(label(y), lang));
  return (
    <div className="flex flex-wrap gap-2">
      {sorted.map((a) => (
        <label
          key={a.id}
          className="flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-xs has-[:checked]:border-brand has-[:checked]:bg-brand/10"
        >
          <input type="checkbox" name={name} value={a.id} defaultChecked={selected.includes(a.id)} className="accent-[var(--color-brand)]" />
          {label(a)}
        </label>
      ))}
    </div>
  );
}
