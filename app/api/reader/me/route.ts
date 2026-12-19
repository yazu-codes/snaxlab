import { readerHandler } from "@/lib/readers";

/** GET → this reader's name and permissions (used to check the token is still valid). */
export const GET = readerHandler(async (r) => ({ name: r.name, canLink: r.canLink }));
