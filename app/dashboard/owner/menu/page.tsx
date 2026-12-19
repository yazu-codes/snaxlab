import { asc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import type { Dict, Lang } from "@/lib/i18n";
import { AllergenPicker } from "@/components/AllergenPicker";
import { createItem, updateItem } from "../actions";

type Item = typeof s.menuItems.$inferSelect;
type Allergen = typeof s.allergens.$inferSelect;

function ItemForm({
  d,
  lang,
  allergens,
  item,
  selected,
  action,
}: {
  d: Dict;
  lang: Lang;
  allergens: Allergen[];
  item?: Item;
  selected?: string[];
  action: (f: FormData) => Promise<void>;
}) {
  const O = d.owner;
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">{O.nameBg}</label>
          <input name="nameBg" required defaultValue={item?.nameBg} className="input" />
        </div>
        <div>
          <label className="label">{O.nameEn}</label>
          <input name="nameEn" required defaultValue={item?.nameEn} className="input" />
        </div>
        <div>
          <label className="label">{O.descBg}</label>
          <input name="descriptionBg" defaultValue={item?.descriptionBg} className="input" />
        </div>
        <div>
          <label className="label">{O.descEn}</label>
          <input name="descriptionEn" defaultValue={item?.descriptionEn} className="input" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className="label">{O.kind}</label>
          <select name="kind" defaultValue={item?.kind ?? "SINGLE"} className="input">
            <option value="SINGLE">{O.single}</option>
            <option value="COMBO">{O.combo}</option>
          </select>
        </div>
        <div>
          <label className="label">{O.priceWalkIn}</label>
          <input name="priceWalkIn" type="number" step="0.01" min="0" required defaultValue={item?.priceWalkIn} className="input" />
        </div>
        <div>
          <label className="label">{O.priceCard}</label>
          <input name="priceCard" type="number" step="0.01" min="0" required defaultValue={item?.priceCard} className="input" />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={item?.active ?? true} />
          {O.active}
        </label>
      </div>
      <div>
        <label className="label">{O.allergens}</label>
        <AllergenPicker all={allergens} selected={selected} lang={lang} />
      </div>
      <button className="btn-primary btn-sm">{item ? d.common.save : d.common.add}</button>
    </form>
  );
}

export default async function MenuItems() {
  await requireRole("OWNER");
  const { lang, d } = await getT();
  const [items, allergens, links] = await Promise.all([
    db.select().from(s.menuItems).orderBy(asc(s.menuItems.nameBg)),
    db.select().from(s.allergens).orderBy(asc(s.allergens.code)),
    db.select().from(s.menuItemAllergens),
  ]);
  return (
    <div className="space-y-6">
      <h1 className="h1">{d.owner.menuTitle}</h1>
      <section className="card">
        <h2 className="h2 mb-3">{d.owner.newItem}</h2>
        <ItemForm d={d} lang={lang} allergens={allergens} action={createItem} />
      </section>
      <div className="space-y-3">
        {items.map((it) => (
          <details key={it.id} className="card">
            <summary className="flex cursor-pointer items-center justify-between gap-3">
              <span className="font-medium">
                {lang === "bg" ? it.nameBg : it.nameEn}
                {it.kind === "COMBO" && <span className="ml-2 badge bg-cream text-muted">{d.owner.combo}</span>}
                {!it.active && <span className="ml-2 badge bg-cream text-muted">{d.owner.inactive}</span>}
              </span>
              <span className="text-sm text-muted">
                €{it.priceWalkIn} · <span className="text-brand">€{it.priceCard}</span>
              </span>
            </summary>
            <div className="mt-4">
              <ItemForm
                d={d}
                lang={lang}
                allergens={allergens}
                item={it}
                selected={links.filter((l) => l.menuItemId === it.id).map((l) => l.allergenId)}
                action={updateItem.bind(null, it.id)}
              />
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
