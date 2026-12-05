import type { SearchParams } from "@/lib/queries";

export function searchParamsOf(request: Request): SearchParams {
  return Object.fromEntries(new URL(request.url).searchParams.entries());
}

export const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });
export const notFound = () => Response.json({ error: "Not found" }, { status: 404 });

export const EXPORT_LIMIT = 20_000;
