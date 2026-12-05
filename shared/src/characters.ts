// Playable characters: picked on the home screen (gender first, then a character of that gender).

export type Gender = "male" | "female";
export const GENDERS: readonly Gender[] = ["female", "male"];
export const isGender = (v: unknown): v is Gender => v === "male" || v === "female";

export interface CharacterDef {
  id: string;
  gender: Gender;
  name: string;
  /**
   * Sprite sheet under client/public/: rows top→bottom = down, left, right, up;
   * columns = walk frames (a single column means one pose per direction).
   */
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  columns: number;
  /** Column used when standing still. */
  standColumn: number;
  /** Row just below the feet in every frame (the sprite is anchored there). */
  feetRow: number;
  /** Height of the body in sheet pixels (used to draw every character at the same on-screen height). */
  bodyHeight: number;
}

/**
 * Every character uses the maid's frame layout and body size: 72 px tall frames (40 px wide, wider only when
 * the figure needs it), feet on row 70, body ~60 px tall. Every sheet has 3 columns (step, stand, step).
 * Build walk sheets from a 4x4 source with client/assets-src/characters/build_walk_sheet.py, or derive the
 * 3 columns from a single turnaround pose with client/assets-src/characters/build_turnaround_sheet.py.
 */
export const CUSTOMER_CHARACTERS: CharacterDef[] = [
  {
    id: "maid",
    gender: "female",
    name: "Cô hầu gái",
    sheet: "assets/characters/maid.png", // built by client/assets-src/characters/build_maid.py
    frameWidth: 40,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
  {
    id: "young_master",
    gender: "male",
    name: "Cậu thiếu gia",
    sheet: "assets/characters/young_master.png",
    frameWidth: 40,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
  {
    id: "schoolgirl",
    gender: "female",
    name: "Cô nữ sinh",
    sheet: "assets/characters/schoolgirl.png",
    frameWidth: 52,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
  {
    id: "schoolboy",
    gender: "male",
    name: "Cậu học sinh",
    sheet: "assets/characters/schoolboy.png",
    frameWidth: 40,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
  {
    id: "pink_girl",
    gender: "female",
    name: "Bé váy hồng",
    sheet: "assets/characters/pink_girl.png", // 3-column walk frames built by client/assets-src/characters/build_turnaround_sheet.py
    frameWidth: 40,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
];

export const CHARACTERS: CharacterDef[] = [
  ...CUSTOMER_CHARACTERS,
  {
    id: "bat_girl",
    gender: "female",
    name: "Cô bé dơi",
    sheet: "assets/characters/bat_girl.png",
    frameWidth: 50,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
  {
    id: "potion_boy",
    gender: "male",
    name: "Cậu bé pha thuốc",
    sheet: "assets/characters/potion_boy.png",
    frameWidth: 46,
    frameHeight: 72,
    columns: 3,
    standColumn: 1,
    feetRow: 71,
    bodyHeight: 60,
  },
];

/**
 * The tea shop's staff NPC (T117). Not in CHARACTERS / CUSTOMER_CHARACTERS: it is neither pickable in the lobby
 * nor drawn as a customer. Built by client/assets-src/characters/build_staff_sheet.py.
 */
export const STAFF_CHARACTER: CharacterDef = {
  id: "staff",
  gender: "female",
  name: "Nhân viên",
  sheet: "assets/characters/staff.png",
  frameWidth: 46,
  frameHeight: 72,
  columns: 3,
  standColumn: 1,
  feetRow: 71,
  bodyHeight: 60,
};

/**
 * The restaurant's chef NPC (T118). Not in CHARACTERS / CUSTOMER_CHARACTERS (neither pickable nor a customer).
 * Built by client/assets-src/characters/build_chef_sheet.py.
 */
export const CHEF_CHARACTER: CharacterDef = {
  id: "chef",
  gender: "male",
  name: "Nhân viên",
  sheet: "assets/characters/chef.png",
  frameWidth: 48,
  frameHeight: 72,
  columns: 3,
  standColumn: 1,
  feetRow: 71,
  bodyHeight: 60,
};

export const getCharacter = (id: unknown): CharacterDef | undefined => CHARACTERS.find((c) => c.id === id);
export const charactersOf = (gender: Gender) => CHARACTERS.filter((c) => c.gender === gender);
export const defaultCharacterOf = (gender: Gender): CharacterDef => charactersOf(gender)[0];
