/**
 * Demo family: 1 parent with 3 children, to see how the data fits together.
 * Used by the "Create demo family" button (Owner → Parents) and `npm run demo`.
 *
 *   Parent  demo.parent@snaxlab.test   (random password, shown once)
 *   ├─ Мила   grade 2  gluten          favourite: gluten-free item   PAID this month, meals chosen
 *   ├─ Борис  grade 5  milk + eggs     favourite: turkey sandwich    PENDING (pay in shop)
 *   └─ Ема    grade 7  no allergies    no subscription               one card purchase
 *
 * Re-running replaces the demo family. Demo menu items and daily menus are
 * added only if the menu is empty. Nothing else is touched.
 */
import { randomBytes } from "node:crypto";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../db/schema";
import { quoteMonth } from "./billing";
import { addDays, firstEditableDate, isSchoolDay, monthOf, nextSchoolDayOnOrAfter, sofiaNow } from "./dates";
import { hashPassword } from "./password";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DemoDb = NodePgDatabase<any>;

export const DEMO_EMAIL = "demo.parent@snaxlab.test";
const menuNotes: string[] = [];

const CARD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const card = () => "SNX-" + Array.from(randomBytes(10), (b) => CARD_ALPHABET[b % CARD_ALPHABET.length]).join("");
const password = () => "demo-" + randomBytes(6).toString("base64url");

const DEMO_ITEMS: { nameBg: string; nameEn: string; kind: "SINGLE" | "COMBO"; w: string; c: string; al: string[] }[] = [
  { nameBg: "Баница със сирене", nameEn: "Cheese banitsa", kind: "SINGLE", w: "2.20", c: "1.80", al: ["gluten", "eggs", "milk"] },
  { nameBg: "Кифла с шоколад", nameEn: "Chocolate roll", kind: "SINGLE", w: "1.60", c: "1.30", al: ["gluten", "milk", "soy"] },
  { nameBg: "Сандвич с пуешко", nameEn: "Turkey sandwich", kind: "SINGLE", w: "3.20", c: "2.70", al: ["gluten", "mustard"] },
  { nameBg: "Пица парче", nameEn: "Pizza slice", kind: "SINGLE", w: "2.50", c: "2.10", al: ["gluten", "milk"] },
  { nameBg: "Банан и ориз (без глутен)", nameEn: "Rice cake & banana (gluten-free)", kind: "SINGLE", w: "2.00", c: "1.70", al: [] },
  { nameBg: "Комбо: баница + айрян", nameEn: "Combo: banitsa + ayran", kind: "COMBO", w: "3.20", c: "2.60", al: ["gluten", "eggs", "milk"] },
  { nameBg: "Комбо: сандвич + сок", nameEn: "Combo: sandwich + juice", kind: "COMBO", w: "4.20", c: "3.50", al: ["gluten", "mustard"] },
];

async function settings(db: DemoDb) {
  const rows = await db.select().from(s.settings);
  const get = (k: string, d: string) => rows.find((r) => r.key === k)?.value ?? d;
  return { monthlyPrice: Number(get("monthly_price", "70.00")), cutoffHour: Number(get("cutoff_hour", "19")) };
}

export async function removeDemo(db: DemoDb) {
  const res = await db.delete(s.users).where(eq(s.users.email, DEMO_EMAIL)).returning({ id: s.users.id });
  return res.length;
}

async function ensureMenu(db: DemoDb, closed: Set<string>) {
  const allergens = await db.select().from(s.allergens);
  if (allergens.length === 0) throw new Error("No allergens in the database. Deploy first (the release step seeds them).");
  const A = (code: string) => allergens.find((a) => a.code === code)!.id;

  let items = await db.select().from(s.menuItems).where(eq(s.menuItems.active, true)).orderBy(asc(s.menuItems.nameBg));
  if (items.length === 0) {
    for (const it of DEMO_ITEMS) {
      const [row] = await db
        .insert(s.menuItems)
        .values({ nameBg: it.nameBg, nameEn: it.nameEn, kind: it.kind, priceWalkIn: it.w, priceCard: it.c })
        .returning();
      if (it.al.length) await db.insert(s.menuItemAllergens).values(it.al.map((c) => ({ menuItemId: row.id, allergenId: A(c) })));
    }
    items = await db.select().from(s.menuItems).where(eq(s.menuItems.active, true)).orderBy(asc(s.menuItems.nameBg));
    menuNotes.push(`Added ${items.length} demo menu items.`);
  }

  // Daily menus for the next 10 school days that don't have one yet.
  const today = sofiaNow().date;
  const existing = new Set(
    (await db.select({ date: s.dailyMenuItems.date }).from(s.dailyMenuItems).where(gte(s.dailyMenuItems.date, today))).map((r) => r.date),
  );
  let added = 0;
  for (let d = nextSchoolDayOnOrAfter(today, closed), n = 0; n < 10; d = addDays(d, 1)) {
    if (!isSchoolDay(d, closed)) continue;
    n++;
    if (existing.has(d)) continue;
    // Rotate through the items so each day looks different; always include every item up to 6.
    const offset = n % items.length;
    const pick = [...items.slice(offset), ...items.slice(0, offset)].slice(0, 6);
    await db.insert(s.dailyMenuItems).values(pick.map((it, position) => ({ date: d, menuItemId: it.id, position, isDefault: position === 0 })));
    added++;
  }
  if (added) menuNotes.push(`Added daily menus for ${added} school days.`);
  return items;
}

export type DemoReport = { email: string; password: string; lines: string[]; notes: string[] };

/** Create (or re-create) the demo family. Returns the parent's password and a summary. */
export async function createDemo(db: DemoDb): Promise<DemoReport> {
  const notes: string[] = [];

  const closed = new Set((await db.select({ date: s.closedDays.date }).from(s.closedDays)).map((r) => r.date));
  const cfg = await settings(db);
  const items = await ensureMenu(db, closed);
  notes.push(...menuNotes.splice(0));
  const allergens = await db.select().from(s.allergens);
  const A = (code: string) => allergens.find((a) => a.code === code)!;

  const replaced = await removeDemo(db);
  if (replaced) notes.push("Replaced the previous demo family.");

  // ---- Parent ----
  const pw = password();
  const [parent] = await db
    .insert(s.users)
    .values({
      email: DEMO_EMAIL,
      name: "Деница Демо",
      phone: "0888 000 111",
      role: "PARENT",
      lang: "bg",
      emailVerified: new Date(),
      passwordHash: hashPassword(pw),
      passwordSetAt: new Date(),
    })
    .returning();

  // ---- Children ----
  const itemsWithAllergens = await db.select().from(s.menuItemAllergens).where(inArray(s.menuItemAllergens.menuItemId, items.map((i) => i.id)));
  const safeFor = (codes: string[]) => {
    const bad = new Set(codes.map((c) => A(c).id));
    return items.filter((i) => !itemsWithAllergens.some((l) => l.menuItemId === i.id && bad.has(l.allergenId)));
  };
  const byName = (part: string) => items.find((i) => i.nameEn.toLowerCase().includes(part)) ?? items[0];

  const kids = [
    { firstName: "Мила", grade: 2, allergies: ["gluten"], preferences: "Без люто. Обича плодове.", favorite: safeFor(["gluten"])[0], sub: "PAID" as const },
    { firstName: "Борис", grade: 5, allergies: ["milk", "eggs"], preferences: "Голяма порция.", favorite: byName("turkey"), sub: "PENDING" as const },
    { firstName: "Ема", grade: 7, allergies: [] as string[], preferences: "", favorite: byName("pizza"), sub: null },
  ];

  const month = monthOf(sofiaNow().date);
  const quote = quoteMonth(month, cfg.monthlyPrice, firstEditableDate(cfg.cutoffHour), closed);
  const summary: string[] = [];

  for (const k of kids) {
    const [child] = await db
      .insert(s.members)
      .values({
        type: "CHILD",
        firstName: k.firstName,
        lastName: "Демо",
        grade: k.grade,
        parentId: parent.id,
        cardCode: card(),
        preferences: k.preferences,
        allergyConsentAt: k.allergies.length ? new Date() : null,
      })
      .returning();
    if (k.allergies.length) await db.insert(s.memberAllergens).values(k.allergies.map((c) => ({ memberId: child.id, allergenId: A(c).id })));
    if (k.favorite) await db.insert(s.memberFavoriteItems).values({ memberId: child.id, menuItemId: k.favorite.id });

    let subText = "no subscription";
    let mealsText = "";
    if (k.sub && quote) {
      await db.insert(s.subscriptions).values({
        memberId: child.id,
        month,
        startDate: quote.startDate,
        endDate: quote.endDate,
        amount: quote.amount.toFixed(2),
        status: k.sub,
        paidAt: k.sub === "PAID" ? new Date() : null,
      });
      subText = `${k.sub} ${month} ${quote.startDate}..${quote.endDate} €${quote.amount.toFixed(2)}`;

      if (k.sub === "PAID") {
        // Choose a safe meal for the first 3 covered days that have a menu.
        const days = await db
          .selectDistinct({ date: s.dailyMenuItems.date })
          .from(s.dailyMenuItems)
          .where(and(gte(s.dailyMenuItems.date, quote.startDate)))
          .orderBy(asc(s.dailyMenuItems.date))
          .limit(3);
        const safe = new Set(safeFor(k.allergies).map((i) => i.id));
        const chosen: string[] = [];
        for (const { date } of days) {
          if (date > quote.endDate) break;
          const menu = await db.select().from(s.dailyMenuItems).where(eq(s.dailyMenuItems.date, date)).orderBy(asc(s.dailyMenuItems.position));
          const pick = menu.find((m) => safe.has(m.menuItemId));
          if (!pick) continue;
          await db.insert(s.mealOrders).values({ memberId: child.id, date, menuItemId: pick.menuItemId, source: "CHOSEN", status: "PLANNED" });
          chosen.push(`${date} ${items.find((i) => i.id === pick.menuItemId)?.nameBg}`);
        }
        mealsText = chosen.length ? `meals chosen: ${chosen.join("; ")}` : "no menu published yet";
      }
    } else if (k.sub && !quote) {
      subText = "no school days left this month: subscription skipped";
    }

    if (!k.sub) {
      // A walk-in purchase at card prices.
      const it = k.favorite ?? items[0];
      await db.insert(s.purchases).values({
        memberId: child.id,
        items: [{ menuItemId: it.id, name: it.nameBg, qty: 2, price: it.priceCard }],
        total: (Number(it.priceCard) * 2).toFixed(2),
      });
      mealsText = `card purchase: 2× ${it.nameBg} €${(Number(it.priceCard) * 2).toFixed(2)}`;
    }

    summary.push(
      [
        `${k.firstName} Демо · grade ${k.grade} · card ${child.cardCode}`,
        `allergies: ${k.allergies.length ? k.allergies.map((c) => A(c).nameBg).join(", ") : "none"} · favourite: ${k.favorite?.nameBg ?? "—"}`,
        `preferences: ${k.preferences || "—"}`,
        `subscription: ${subText}`,
        mealsText,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  return { email: DEMO_EMAIL, password: pw, lines: summary, notes };
}
