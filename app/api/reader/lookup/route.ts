import { readerHandler } from "@/lib/readers";
import { lookupByCard } from "@/lib/services";

/** POST { uid } → member card result (name, grade, allergies, today's meal). */
export const POST = readerHandler(async (_r, body) => lookupByCard(String(body.uid ?? "")));
