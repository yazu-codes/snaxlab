import type { Dict, Lang } from "@/lib/i18n";
import { AllergenPicker } from "./AllergenPicker";

type A = { id: string; nameBg: string; nameEn: string };
type Item = { id: string; nameBg: string; nameEn: string };
type Child = {
  firstName: string;
  lastName: string;
  grade: number | null;
  preferences: string;
  allergyConsentAt: Date | null;
};

/** Shared fields for adding/editing a child: name, grade, allergies, preferences, favourites. */
export function ChildFields({
  d,
  lang,
  allergens,
  items,
  child,
  selectedAllergens = [],
  selectedFavorites = [],
}: {
  d: Dict;
  lang: Lang;
  allergens: A[];
  items: Item[];
  child?: Child;
  selectedAllergens?: string[];
  selectedFavorites?: string[];
}) {
  const nm = (x: Item) => (lang === "bg" ? x.nameBg : x.nameEn);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label">{d.family.firstName}</label>
          <input name="firstName" required maxLength={60} defaultValue={child?.firstName} className="input" />
        </div>
        <div>
          <label className="label">{d.family.lastName}</label>
          <input name="lastName" maxLength={60} defaultValue={child?.lastName} className="input" />
        </div>
        <div>
          <label className="label">{d.family.grade}</label>
          <select name="grade" required className="input" defaultValue={child?.grade ?? ""}>
            <option value="" disabled />
            {[1, 2, 3, 4, 5, 6, 7, 8].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label">{d.family.allergies}</label>
        <AllergenPicker all={allergens} selected={selectedAllergens} lang={lang} />
      </div>
      <label className="flex items-start gap-2 text-xs text-muted">
        <input type="checkbox" name="consent" defaultChecked={Boolean(child?.allergyConsentAt)} className="mt-0.5" />
        {d.family.consent}
      </label>
      <div>
        <label className="label">{d.admin.preferences}</label>
        <textarea
          name="preferences"
          rows={2}
          maxLength={500}
          defaultValue={child?.preferences}
          placeholder={d.admin.preferencesHint}
          className="input"
        />
      </div>
      {items.length > 0 && (
        <div>
          <label className="label">{d.admin.favorites}</label>
          <div className="flex flex-wrap gap-2">
            {items.map((it) => (
              <label
                key={it.id}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-xs has-[:checked]:border-brand has-[:checked]:bg-brand/10"
              >
                <input type="checkbox" name="favorite" value={it.id} defaultChecked={selectedFavorites.includes(it.id)} />
                {nm(it)}
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
