// Character metaobject (`character`, display name key `name`).
//
// The store already has this type with 195 published entries (read from
// bumpa-redirect-dev on 2026-12-18): name (required), birthday (text,
// "January 14"), story, video, images. Variants point at it through
// custom.character (no values yet).
//
// The target shape below merges what Bumpa Built asked for on 2026-12-18 with
// what the headless storefront reads (family, images as gallery, friends). The plan
// is additive: existing fields are reused when their type matches, new keys are
// created, nothing is retyped or deleted. New fields are created OPTIONAL in
// Shopify so the 195 existing entries stay valid and editable; Studio enforces
// "required" until every entry is filled, then requiredness can be tightened in
// Shopify with a separate, approved step.

export type CharacterFieldType =
  | "single_line_text_field"
  | "multi_line_text_field"
  | "number_integer"
  | "list.single_line_text_field"
  | "file_reference"
  | "list.file_reference"
  | "list.metaobject_reference"
  | "color";

export interface CharacterFieldDef {
  key: string;
  name: string;
  type: CharacterFieldType;
  /** Required for a complete character in Studio. */
  required: boolean;
  validations?: { name: string; value: string }[];
  example: string;
  help?: string;
}

export const CHARACTER_TYPE = "character";

/** Same values as the variant series list (custom.category) on the dev store. */
export const CHARACTER_FAMILIES = ["Dinosaurs", "Farm", "Pets", "Ocean", "Wild", "Fantasy", "Bugs", "Reptiles & Amphibians", "Novelty", "Holiday"];

export const CHARACTER_FIELDS: CharacterFieldDef[] = [
  { key: "character_id", name: "Character ID", type: "single_line_text_field", required: true, example: "CH001", validations: [{ name: "regex", value: "^CH[0-9]{3,}$" }], help: "CH followed by at least three digits. Must be unique across characters." },
  { key: "name", name: "Name", type: "single_line_text_field", required: true, example: "Pip" },
  { key: "family", name: "Family", type: "single_line_text_field", required: true, example: "Ocean", validations: [{ name: "choices", value: JSON.stringify(CHARACTER_FAMILIES) }], help: "Same list as the variant series (custom.category). Drives the storefront badge and hero color." },
  { key: "animal_type", name: "Animal type", type: "single_line_text_field", required: true, example: "Axolotl" },
  { key: "birth_month", name: "Birthday month", type: "number_integer", required: true, example: "1", validations: [{ name: "min", value: "1" }, { name: "max", value: "12" }] },
  { key: "birth_day", name: "Birthday day", type: "number_integer", required: true, example: "14", validations: [{ name: "min", value: "1" }, { name: "max", value: "31" }] },
  { key: "personality", name: "Personality", type: "list.single_line_text_field", required: true, example: "Curious, Goofy" },
  { key: "tagline", name: "Short tagline", type: "single_line_text_field", required: true, example: "Always smiling. Usually up to something." },
  { key: "story", name: "Character story", type: "multi_line_text_field", required: true, example: "Pip loves exploring underwater caves..." },
  { key: "images", name: "Images", type: "list.file_reference", required: true, example: "pip.webp, pip-2.webp", validations: [{ name: "file_type_options", value: JSON.stringify(["Image"]) }], help: "The first image is the hero photo; the rest form the gallery." },
  { key: "video", name: "Character video", type: "file_reference", required: false, example: "pip.mp4", validations: [{ name: "file_type_options", value: JSON.stringify(["Video"]) }] },
  { key: "friends", name: "Friends", type: "list.metaobject_reference", required: false, example: "Bao, Bluebell", help: "Hand-picked characters. The storefront falls back to same-family matches when empty." },
  { key: "signature_color", name: "Signature color", type: "color", required: false, example: "#72E5DA" },
];

/**
 * Store fields kept as they are. `birthday` is populated on every entry and is
 * what the storefront can read today; it stays until readers move to
 * birth_month/birth_day.
 */
export const CHARACTER_LEGACY_KEYS = ["birthday"] as const;

export interface StoreFieldDef {
  key: string;
  type: string;
  required: boolean;
}

export interface CharacterPlan {
  create: CharacterFieldDef[];
  reuse: { key: string; type: string; requiredInStore: boolean; requiredInStudio: boolean }[];
  conflicts: string[];
  /** Fields Studio treats as required that Shopify does not (yet). */
  studioOnlyRequired: string[];
}

/** Compare the target shape with the store's `character` definition. Pure, read-only. */
export function characterPlan(store: StoreFieldDef[] | null): CharacterPlan {
  const plan: CharacterPlan = { create: [], reuse: [], conflicts: [], studioOnlyRequired: [] };
  if (!store) {
    plan.conflicts.push("The character metaobject type does not exist in this store. Create the full type in a separate, approved step.");
    return plan;
  }
  const byKey = new Map(store.map((f) => [f.key, f]));
  for (const f of CHARACTER_FIELDS) {
    const s = byKey.get(f.key);
    if (!s) {
      plan.create.push(f);
      if (f.required) plan.studioOnlyRequired.push(f.key);
      continue;
    }
    if (s.type !== f.type) {
      // Never change the type of an existing field in place.
      plan.conflicts.push(`character.${f.key} is ${s.type} in the store but ${f.type} in the target. Keep the store type and choose a new key.`);
      continue;
    }
    plan.reuse.push({ key: f.key, type: s.type, requiredInStore: s.required, requiredInStudio: f.required });
    if (f.required && !s.required) plan.studioOnlyRequired.push(f.key);
  }
  return plan;
}

/** Input for metaobjectDefinitionUpdate: create-only operations, never update or delete. */
export function characterDefinitionOperations(plan: CharacterPlan, characterDefinitionId: string) {
  return plan.create.map((f) => ({
    create: {
      key: f.key,
      name: f.name,
      type: f.type,
      // Optional in Shopify so existing entries stay saveable. Studio enforces required.
      required: false,
      ...(f.help ? { description: f.help } : {}),
      validations:
        f.type === "list.metaobject_reference"
          ? [{ name: "metaobject_definition_id", value: characterDefinitionId }]
          : (f.validations ?? []),
    },
  }));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Parse the legacy text birthday ("January 14") into month and day numbers. */
export function parseLegacyBirthday(text: string | null | undefined): { month: number; day: number } | null {
  if (!text) return null;
  const m = /^([A-Za-z]+) (\d{1,2})$/.exec(text.trim());
  if (!m) return null;
  const month = MONTHS.indexOf(m[1]) + 1;
  const day = Number(m[2]);
  if (month < 1 || !isValidBirthday(month, day)) return null;
  return { month, day };
}

export function isValidBirthday(month: number, day: number): boolean {
  return Number.isInteger(month) && Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];
}

export function formatBirthday(month: number, day: number): string {
  return `${MONTHS[month - 1]} ${day}`;
}

export type CharacterValues = Record<string, string | null | undefined>;

/**
 * Studio-side completeness check for one character. Returns problems as plain
 * sentences; an empty list means the character is complete.
 */
export function validateCharacter(values: CharacterValues, otherIds: Iterable<string> = []): string[] {
  const problems: string[] = [];
  const has = (k: string) => {
    const v = values[k];
    if (v == null || v.trim() === "") return false;
    if (k === "personality" || k === "images" || k === "friends") {
      try {
        const list = JSON.parse(v);
        return Array.isArray(list) && list.some((x) => typeof x === "string" && x.trim() !== "");
      } catch {
        return false;
      }
    }
    return true;
  };
  for (const f of CHARACTER_FIELDS) {
    if (f.required && !has(f.key)) problems.push(`${f.name} is required.`);
  }
  const id = values.character_id?.trim();
  if (id) {
    if (!/^CH[0-9]{3,}$/.test(id)) problems.push("Character ID must be CH followed by at least three digits, for example CH001.");
    for (const other of otherIds) if (other === id) problems.push(`Character ID ${id} is already used by another character.`);
  }
  if (has("birth_month") && has("birth_day")) {
    const month = Number(values.birth_month);
    const day = Number(values.birth_day);
    if (!isValidBirthday(month, day)) problems.push("Birthday month and day are not a real date.");
  }
  const fam = values.family?.trim();
  if (fam && !CHARACTER_FAMILIES.includes(fam)) problems.push(`Family must be one of: ${CHARACTER_FAMILIES.join(", ")}.`);
  const color = values.signature_color?.trim();
  if (color && !/^#[0-9A-Fa-f]{6}$/.test(color)) problems.push("Signature color must be a hex color such as #72E5DA.");
  return problems;
}

export interface BirthdayBackfillRow {
  id: string;
  handle: string;
  birthday: string | null;
  month: number | null;
  day: number | null;
  action: "set" | "skip_filled" | "skip_unparsed";
}

/** Plan copying the legacy text birthday into birth_month/birth_day. Never overwrites filled values. */
export function birthdayBackfillPlan(
  entries: { id: string; handle: string; birthday: string | null; birth_month: string | null; birth_day: string | null }[],
): BirthdayBackfillRow[] {
  return entries.map((e) => {
    if (e.birth_month || e.birth_day) return { id: e.id, handle: e.handle, birthday: e.birthday, month: null, day: null, action: "skip_filled" };
    const p = parseLegacyBirthday(e.birthday);
    if (!p) return { id: e.id, handle: e.handle, birthday: e.birthday, month: null, day: null, action: "skip_unparsed" };
    return { id: e.id, handle: e.handle, birthday: e.birthday, month: p.month, day: p.day, action: "set" };
  });
}
