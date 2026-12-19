import {
  pgTable,
  pgEnum,
  text,
  timestamp,
  integer,
  boolean,
  date,
  numeric,
  primaryKey,
  uniqueIndex,
  index,
  jsonb,
} from "drizzle-orm/pg-core";
import type { AdapterAccountType } from "next-auth/adapters";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

// ---------- Auth (Auth.js tables) ----------

export const roleEnum = pgEnum("role", ["PARENT", "STAFF", "OWNER"]);
export const langEnum = pgEnum("lang", ["bg", "en"]);

export const users = pgTable("user", {
  id: id(),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  image: text("image"),
  role: roleEnum("role").notNull().default("PARENT"),
  lang: langEnum("lang").notNull().default("bg"),
  phone: text("phone"),
  /** scrypt hash (lib/password.ts) for password sign-in; null = email link only. */
  passwordHash: text("password_hash"),
  passwordSetAt: timestamp("password_set_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

// ---------- Members & cards ----------

export const memberTypeEnum = pgEnum("member_type", ["CHILD", "ADULT"]);

/** Anyone who holds a membership card. Children belong to a parent user. */
export const members = pgTable(
  "member",
  {
    id: id(),
    type: memberTypeEnum("type").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull().default(""),
    grade: integer("grade"), // 1–8 for children
    parentId: text("parent_id").references(() => users.id, { onDelete: "cascade" }),
    /** Random code encoded in the QR on the digital/printed card. */
    cardCode: text("card_code").notNull().unique(),
    /** UID of the physical NFC chip, assigned in store by tapping the card. */
    nfcUid: text("nfc_uid").unique(),
    contact: text("contact"), // optional phone/email for adults
    allergyConsentAt: timestamp("allergy_consent_at"),
    /** Free-text notes from the parent or owner, e.g. "no spicy, likes cheese". */
    preferences: text("preferences").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("member_parent_idx").on(t.parentId)],
);

// ---------- Allergens ----------

export const allergens = pgTable("allergen", {
  id: id(),
  code: text("code").notNull().unique(),
  nameBg: text("name_bg").notNull(),
  nameEn: text("name_en").notNull(),
});

export const memberAllergens = pgTable(
  "member_allergen",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    allergenId: text("allergen_id")
      .notNull()
      .references(() => allergens.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.allergenId] })],
);

// ---------- Menu ----------

export const itemKindEnum = pgEnum("item_kind", ["SINGLE", "COMBO"]);

export const menuItems = pgTable("menu_item", {
  id: id(),
  nameBg: text("name_bg").notNull(),
  nameEn: text("name_en").notNull(),
  descriptionBg: text("description_bg").notNull().default(""),
  descriptionEn: text("description_en").notNull().default(""),
  kind: itemKindEnum("kind").notNull().default("SINGLE"),
  priceWalkIn: numeric("price_walk_in", { precision: 8, scale: 2 }).notNull(),
  priceCard: numeric("price_card", { precision: 8, scale: 2 }).notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const menuItemAllergens = pgTable(
  "menu_item_allergen",
  {
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    allergenId: text("allergen_id")
      .notNull()
      .references(() => allergens.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.menuItemId, t.allergenId] })],
);

/** Items a child likes. At the cutoff, a favourite on the day's menu beats the default. */
export const memberFavoriteItems = pgTable(
  "member_favorite_item",
  {
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.menuItemId] })],
);

/** The options offered to subscribers on a given school day. */
export const dailyMenuItems = pgTable(
  "daily_menu_item",
  {
    date: date("date").notNull(),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    isDefault: boolean("is_default").notNull().default(false),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.date, t.menuItemId] })],
);

// ---------- Calendar ----------

/** Weekdays when the subscription does not run (holidays, school breaks). */
export const closedDays = pgTable("closed_day", {
  date: date("date").primaryKey(),
  reason: text("reason").notNull().default(""),
});

// ---------- Subscriptions ----------

export const subStatusEnum = pgEnum("subscription_status", ["PENDING", "PAID", "CANCELLED"]);

/**
 * One subscription per child per calendar month. Covers school days from
 * startDate to endDate inclusive. Skipping a day before the cutoff moves
 * endDate forward by one school day.
 */
export const subscriptions = pgTable(
  "subscription",
  {
    id: id(),
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    month: text("month").notNull(), // YYYY-MM
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    amount: numeric("amount", { precision: 8, scale: 2 }).notNull(),
    status: subStatusEnum("status").notNull().default("PENDING"),
    paidAt: timestamp("paid_at"),
    confirmedById: text("confirmed_by_id").references(() => users.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subscription_member_month_idx").on(t.memberId, t.month)],
);

// ---------- Meal orders ----------

export const orderSourceEnum = pgEnum("order_source", ["CHOSEN", "DEFAULT"]);
export const orderStatusEnum = pgEnum("order_status", ["PLANNED", "SKIPPED", "COLLECTED"]);

export const mealOrders = pgTable(
  "meal_order",
  {
    id: id(),
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    menuItemId: text("menu_item_id").references(() => menuItems.id),
    source: orderSourceEnum("source").notNull().default("CHOSEN"),
    status: orderStatusEnum("status").notNull().default("PLANNED"),
    collectedAt: timestamp("collected_at"),
    collectedById: text("collected_by_id").references(() => users.id),
    collectedByReaderId: text("collected_by_reader_id").references(() => readers.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("meal_order_member_date_idx").on(t.memberId, t.date), index("meal_order_date_idx").on(t.date)],
);

// ---------- NFC reader devices ----------

/**
 * A paired counter device (Android tablet). It authenticates with a long
 * random token; only its SHA-256 hash is stored. Pairing uses a short
 * one-time code shown as a QR in Settings.
 */
export const readers = pgTable("reader", {
  id: id(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").unique(),
  pairCode: text("pair_code").unique(),
  pairExpiresAt: timestamp("pair_expires_at"),
  canLink: boolean("can_link").notNull().default(true),
  lastSeenAt: timestamp("last_seen_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ---------- Walk-in purchases by card holders ----------

export const purchases = pgTable(
  "purchase",
  {
    id: id(),
    memberId: text("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    items: jsonb("items").$type<{ menuItemId: string; name: string; qty: number; price: string }[]>().notNull(),
    total: numeric("total", { precision: 8, scale: 2 }).notNull(),
    recordedById: text("recorded_by_id").references(() => users.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("purchase_created_idx").on(t.createdAt)],
);

// ---------- Settings & job bookkeeping ----------

export const settings = pgTable("setting", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const jobRuns = pgTable(
  "job_run",
  {
    job: text("job").notNull(),
    target: text("target").notNull(), // e.g. the date the job ran for
    ranAt: timestamp("ran_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.job, t.target] })],
);
