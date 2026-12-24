// The seven characters players picked from before the wardrobe existed (fashion.ts). Nobody draws them any more; what is
// left keeps old saves and old clients working.
// - ShopStore.loadUser refuses a user record with an id that is not in this list: NEVER remove or rename one.
// - Clients from before fashion draw Player.character and Order.looks, so the server still fills them in.

export type Gender = "male" | "female";

export interface LegacyCharacter {
  /** Saved as UserRecord.characterId. */
  id: string;
  gender: Gender;
}

export const LEGACY_CHARACTERS: readonly LegacyCharacter[] = [
  { id: "maid", gender: "female" },
  { id: "young_master", gender: "male" },
  { id: "schoolgirl", gender: "female" },
  { id: "schoolboy", gender: "male" },
  { id: "pink_girl", gender: "female" },
  { id: "bat_girl", gender: "female" },
  { id: "potion_boy", gender: "male" },
];
/** The ones old clients may draw as customers. */
export const LEGACY_CUSTOMER_IDS: readonly string[] = ["maid", "young_master", "schoolgirl", "schoolboy", "pink_girl"];

export const getLegacyCharacter = (id: unknown): LegacyCharacter | undefined => LEGACY_CHARACTERS.find((c) => c.id === id);
export const defaultLegacyCharacter = (gender: Gender): LegacyCharacter => LEGACY_CHARACTERS.find((c) => c.gender === gender)!;

/** Two clients from before fashion can only draw potion_boy holding bat_girl in his arms, whoever pressed the button. */
export const LEGACY_CRADLE_CARRIER = "potion_boy";
const LEGACY_CRADLE_RIDER = "bat_girl";
export const isLegacyCradlePair = (a: string, b: string): boolean =>
  (a === LEGACY_CRADLE_CARRIER && b === LEGACY_CRADLE_RIDER) || (a === LEGACY_CRADLE_RIDER && b === LEGACY_CRADLE_CARRIER);
