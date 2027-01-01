import { eventSaleOpen, getBuildTile, getDecorationDef } from "@boba/shared";

/**
 * Why `kind` (a decorate piece or a build tile, untrusted) cannot be bought now because its event is off, or undefined.
 * Only buying is checked: placed pieces are moved and sold as usual when the event is over.
 */
export function eventSaleClosed(kind: unknown, noelParts: number, tetParts: number): string | undefined {
  const def = getDecorationDef(String(kind)) ?? getBuildTile(String(kind));
  if (!def || eventSaleOpen(def, noelParts, tetParts)) return undefined;
  return def.event === "tet" ? "Đồ Tết chỉ bán trong dịp Tết" : "Đồ Noel chỉ bán trong mùa Noel";
}
