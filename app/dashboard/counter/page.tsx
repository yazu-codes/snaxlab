import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { activeMenuItems } from "./actions";
import { CounterClient } from "./CounterClient";

export const dynamic = "force-dynamic";

export default async function Counter() {
  await requireRole("STAFF");
  const { lang, d } = await getT();
  const items = await activeMenuItems();
  return <CounterClient lang={lang} d={d} items={items} />;
}
