/**
 * Seeds the 14 EU allergens and default settings. Safe to run repeatedly.
 * `npm run db:seed -- --demo` also adds sample menu items and a week of daily menus.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as s from "../db/schema";
import { addDays, nextSchoolDayOnOrAfter, sofiaNow, isWeekend } from "../lib/dates";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
const db = drizzle(pool, { schema: s });

const ALLERGENS: [string, string, string][] = [
  ["gluten", "Глутен", "Gluten"],
  ["crustaceans", "Ракообразни", "Crustaceans"],
  ["eggs", "Яйца", "Eggs"],
  ["fish", "Риба", "Fish"],
  ["peanuts", "Фъстъци", "Peanuts"],
  ["soy", "Соя", "Soy"],
  ["milk", "Мляко", "Milk"],
  ["nuts", "Ядки", "Tree nuts"],
  ["celery", "Целина", "Celery"],
  ["mustard", "Синап", "Mustard"],
  ["sesame", "Сусам", "Sesame"],
  ["sulphites", "Сулфити", "Sulphites"],
  ["lupin", "Лупина", "Lupin"],
  ["molluscs", "Мекотели", "Molluscs"],
];

async function main() {
  for (const [code, nameBg, nameEn] of ALLERGENS)
    await db.insert(s.allergens).values({ code, nameBg, nameEn }).onConflictDoNothing();
  console.log("allergens ok");

  if (!process.argv.includes("--demo")) return;

  const all = await db.select().from(s.allergens);
  const A = (c: string) => all.find((a) => a.code === c)!.id;
  const demo: { nameBg: string; nameEn: string; kind: "SINGLE" | "COMBO"; w: string; c: string; al: string[] }[] = [
    { nameBg: "Баница със сирене", nameEn: "Cheese banitsa", kind: "SINGLE", w: "2.20", c: "1.80", al: ["gluten", "eggs", "milk"] },
    { nameBg: "Кифла с шоколад", nameEn: "Chocolate roll", kind: "SINGLE", w: "1.60", c: "1.30", al: ["gluten", "milk", "soy"] },
    { nameBg: "Сандвич с пуешко", nameEn: "Turkey sandwich", kind: "SINGLE", w: "3.20", c: "2.70", al: ["gluten", "mustard"] },
    { nameBg: "Пица парче", nameEn: "Pizza slice", kind: "SINGLE", w: "2.50", c: "2.10", al: ["gluten", "milk"] },
    { nameBg: "Банан и ориз (без глутен)", nameEn: "Rice cake & banana (gluten-free)", kind: "SINGLE", w: "2.00", c: "1.70", al: [] },
    { nameBg: "Комбо: баница + айрян", nameEn: "Combo: banitsa + ayran", kind: "COMBO", w: "3.20", c: "2.60", al: ["gluten", "eggs", "milk"] },
    { nameBg: "Комбо: сандвич + сок", nameEn: "Combo: sandwich + juice", kind: "COMBO", w: "4.20", c: "3.50", al: ["gluten", "mustard"] },
  ];
  const ids: string[] = [];
  for (const it of demo) {
    const [row] = await db
      .insert(s.menuItems)
      .values({ nameBg: it.nameBg, nameEn: it.nameEn, kind: it.kind, priceWalkIn: it.w, priceCard: it.c })
      .returning();
    ids.push(row.id);
    for (const code of it.al) await db.insert(s.menuItemAllergens).values({ menuItemId: row.id, allergenId: A(code) });
  }
  // Next 10 weekdays get 6 options, first one default.
  let d = nextSchoolDayOnOrAfter(sofiaNow().date, new Set());
  for (let n = 0; n < 10; d = addDays(d, 1)) {
    if (isWeekend(d)) continue;
    const pick = [...ids].sort(() => Math.random() - 0.5).slice(0, 6);
    await db
      .insert(s.dailyMenuItems)
      .values(pick.map((menuItemId, position) => ({ date: d, menuItemId, position, isDefault: position === 0 })))
      .onConflictDoNothing();
    n++;
  }
  console.log("demo menu ok");
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
