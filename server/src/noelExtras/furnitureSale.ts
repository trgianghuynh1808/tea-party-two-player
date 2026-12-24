import { eventSaleOpen, getBuildTile, getDecorationDef } from "@boba/shared";

/**
 * Why `kind` (a decorate piece or a build tile, untrusted) cannot be bought now because its event is off, or undefined.
 * Only buying is checked: placed pieces are moved and sold as usual when the event is over.
 */
export function eventSaleClosed(kind: unknown, noelParts: number): string | undefined {
  const def = getDecorationDef(String(kind)) ?? getBuildTile(String(kind));
  return def && !eventSaleOpen(def, noelParts) ? "Đồ Noel chỉ bán trong mùa Noel" : undefined;
}
