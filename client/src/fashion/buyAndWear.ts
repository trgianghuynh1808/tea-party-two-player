import type { FashionResult } from "../ui/WardrobePanel";

/**
 * Buy something, then put it on. Once paid the purchase stands: when only the second step fails or gets no answer the
 * result is still ok, with `worn: false`, so it is never reported as a failed purchase.
 */
export async function buyAndWear(
  buy: () => Promise<FashionResult>,
  wear: () => Promise<FashionResult>,
): Promise<{ ok: true; worn: boolean } | Extract<FashionResult, { ok: false }>> {
  const bought = await buy();
  if (!bought.ok) return bought;
  const worn = await wear().catch((): FashionResult => ({ ok: false, error: "failed" }));
  return { ok: true, worn: worn.ok };
}
