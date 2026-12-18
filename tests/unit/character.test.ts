import { describe, expect, it } from "vitest";
import {
  CHARACTER_FIELDS,
  birthdayBackfillPlan,
  characterDefinitionOperations,
  characterPlan,
  parseLegacyBirthday,
  validateCharacter,
} from "../../app/lib/domain/character";

// The `character` definition as read from bumpa-redirect-dev on 2026-12-18.
const STORE = [
  { key: "name", type: "single_line_text_field", required: true },
  { key: "birthday", type: "single_line_text_field", required: false },
  { key: "story", type: "multi_line_text_field", required: false },
  { key: "video", type: "file_reference", required: false },
  { key: "images", type: "list.file_reference", required: false },
];

const complete = {
  character_id: "CH001",
  name: "Pip",
  animal_type: "Axolotl",
  birth_month: "1",
  birth_day: "14",
  personality: JSON.stringify(["Curious", "Goofy"]),
  tagline: "Always smiling. Usually up to something.",
  story: "Pip loves exploring underwater caves...",
  family: "Reptiles & Amphibians",
  images: JSON.stringify(["gid://shopify/MediaImage/1"]),
};

describe("character schema plan against the dev store", () => {
  const plan = characterPlan(STORE);
  it("reuses matching fields and creates only the missing keys", () => {
    expect(plan.reuse.map((r) => r.key).sort()).toEqual(["images", "name", "story", "video"]);
    expect(plan.create.map((c) => c.key)).toEqual(["character_id", "family", "animal_type", "birth_month", "birth_day", "personality", "tagline", "friends", "signature_color"]);
    expect(plan.conflicts).toEqual([]);
  });
  it("never deletes or retypes legacy fields", () => {
    const ops = characterDefinitionOperations(plan, "gid://shopify/MetaobjectDefinition/44462014529");
    expect(ops.every((o) => Object.keys(o).join() === "create")).toBe(true);
    expect(ops.some((o) => ["birthday", "images"].includes(o.create.key))).toBe(false);
    expect(ops.find((o) => o.create.key === "friends")!.create.validations).toEqual([{ name: "metaobject_definition_id", value: "gid://shopify/MetaobjectDefinition/44462014529" }]);
  });
  it("creates new fields optional in Shopify so existing entries stay saveable", () => {
    expect(characterDefinitionOperations(plan, "x").every((o) => o.create.required === false)).toBe(true);
    expect(plan.studioOnlyRequired).toContain("story");
    expect(plan.studioOnlyRequired).toContain("character_id");
    expect(plan.studioOnlyRequired).not.toContain("video");
    expect(plan.studioOnlyRequired).not.toContain("signature_color");
  });
  it("reports a type clash instead of changing the store type", () => {
    const p = characterPlan([...STORE, { key: "tagline", type: "multi_line_text_field", required: false }]);
    expect(p.conflicts[0]).toMatch(/character\.tagline/);
    expect(p.create.some((c) => c.key === "tagline")).toBe(false);
  });
  it("matches the requested field list", () => {
    expect(CHARACTER_FIELDS.filter((f) => !f.required).map((f) => f.key)).toEqual(["video", "friends", "signature_color"]);
    expect(CHARACTER_FIELDS).toHaveLength(13);
  });
});

describe("character validation", () => {
  it("accepts a complete character", () => {
    expect(validateCharacter(complete)).toEqual([]);
  });
  it("lists every missing required field", () => {
    const p = validateCharacter({ name: "Pip" });
    expect(p).toHaveLength(9);
    expect(p).toContain("Images is required.");
  });
  it("rejects bad ids, duplicate ids, impossible dates and bad colors", () => {
    expect(validateCharacter({ ...complete, character_id: "C1" }).join()).toMatch(/CH followed/);
    expect(validateCharacter(complete, ["CH001"]).join()).toMatch(/already used/);
    expect(validateCharacter({ ...complete, birth_month: "2", birth_day: "30" }).join()).toMatch(/not a real date/);
    expect(validateCharacter({ ...complete, signature_color: "teal" }).join()).toMatch(/hex color/);
    expect(validateCharacter({ ...complete, personality: "[]" })).toContain("Personality is required.");
    expect(validateCharacter({ ...complete, family: "Space" }).join()).toMatch(/Family must be one of/);
  });
});

describe("legacy birthday backfill", () => {
  it("parses the existing text format", () => {
    expect(parseLegacyBirthday("January 14")).toEqual({ month: 1, day: 14 });
    expect(parseLegacyBirthday("February 29")).toEqual({ month: 2, day: 29 });
    expect(parseLegacyBirthday("February 30")).toBeNull();
    expect(parseLegacyBirthday("14 Jan")).toBeNull();
  });
  it("never overwrites filled values", () => {
    const rows = birthdayBackfillPlan([
      { id: "1", handle: "friend-ace", birthday: "January 14", birth_month: null, birth_day: null },
      { id: "2", handle: "friend-pip", birthday: "June 21", birth_month: "6", birth_day: "21" },
      { id: "3", handle: "friend-x", birthday: null, birth_month: null, birth_day: null },
    ]);
    expect(rows.map((r) => r.action)).toEqual(["set", "skip_filled", "skip_unparsed"]);
    expect(rows[0]).toMatchObject({ month: 1, day: 14 });
  });
});
