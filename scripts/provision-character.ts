// Expand the `character` metaobject to the shape in app/lib/domain/character.ts.
// Additive only: creates missing field definitions (optional in Shopify), never
// retypes, renames or deletes an existing field, and never touches entries
// unless --backfill-birthdays is also passed.
//
// Dry run by default. Writes need BOTH --apply and an allowlisted dev shop:
//   STUDIO_ALLOWED_SHOPS=bumpa-redirect-dev.myshopify.com \
//   npm run provision:character -- --shop=bumpa-redirect-dev.myshopify.com                         # dry run
//   npm run provision:character -- --shop=bumpa-redirect-dev.myshopify.com --apply                 # add fields
//   npm run provision:character -- --shop=bumpa-redirect-dev.myshopify.com --backfill-birthdays    # dry run backfill
//   npm run provision:character -- --shop=... --backfill-birthdays --apply                         # copy birthday text into month/day

import {
  CHARACTER_TYPE,
  birthdayBackfillPlan,
  characterDefinitionOperations,
  characterPlan,
  type StoreFieldDef,
} from "../app/lib/domain/character";
import { liveGateway } from "../app/lib/server/liveGateway.server";
import { arg, assertShopAllowed } from "./guard";

const DEFINITION_QUERY = `query StudioCharacterDefinition($type: String!) {
  metaobjectDefinitionByType(type: $type) { id metaobjectsCount fieldDefinitions { key required type { name } } }
}`;
const UPDATE_DEF = `mutation StudioCharacterDefinitionUpdate($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
  metaobjectDefinitionUpdate(id: $id, definition: $definition) { metaobjectDefinition { id } userErrors { field message code } }
}`;
const ENTRIES_QUERY = `query StudioCharacterEntries($type: String!, $after: String) {
  metaobjects(type: $type, first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id handle birthday: field(key: "birthday") { value } birth_month: field(key: "birth_month") { value } birth_day: field(key: "birth_day") { value } }
  }
}`;
const UPDATE_ENTRY = `mutation StudioCharacterBirthday($id: ID!, $metaobject: MetaobjectUpdateInput!) {
  metaobjectUpdate(id: $id, metaobject: $metaobject) { metaobject { id } userErrors { field message code } }
}`;

async function main() {
  const shop = assertShopAllowed(arg("shop"));
  const apply = arg("apply") === "true";
  const backfill = arg("backfill-birthdays") === "true";
  const { unauthenticated } = await import("../app/shopify.server");
  const { admin } = await unauthenticated.admin(shop);
  const { client } = liveGateway(shop, admin);
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const request = async (q: string, v: Record<string, unknown>): Promise<any> => {
    const res = await client.request(q, v);
    if (res.errors?.length) throw new Error(res.errors.map((e) => e.message).join("; "));
    return res.data;
  };

  const def = (await request(DEFINITION_QUERY, { type: CHARACTER_TYPE })).metaobjectDefinitionByType;
  const store: StoreFieldDef[] | null = def
    ? def.fieldDefinitions.map((f: { key: string; required: boolean; type: { name: string } }) => ({ key: f.key, required: f.required, type: f.type.name }))
    : null;
  const plan = characterPlan(store);

  console.log(`Character schema dry run for ${shop} (${def?.metaobjectsCount ?? 0} entries)`);
  for (const r of plan.reuse) console.log(`  reuse   character.${r.key} (${r.type}${r.requiredInStore ? ", required" : ""})`);
  for (const c of plan.create) console.log(`  create  character.${c.key} (${c.type}, optional in Shopify${c.required ? ", required in Studio" : ""})`);
  if (plan.conflicts.length) {
    console.log("\nConflicts (never auto-resolved):");
    for (const c of plan.conflicts) console.log(`  - ${c}`);
  }
  if (plan.studioOnlyRequired.length) console.log(`\nRequired in Studio, not yet in Shopify: ${plan.studioOnlyRequired.join(", ")}`);

  if (apply && def && plan.create.length) {
    const data = await request(UPDATE_DEF, { id: def.id, definition: { fieldDefinitions: characterDefinitionOperations(plan, def.id) } });
    const errs = data.metaobjectDefinitionUpdate.userErrors;
    console.log(errs.length ? `  update failed: ${JSON.stringify(errs)}` : `  created ${plan.create.length} field(s).`);
    if (errs.length) process.exit(1);
  }

  if (backfill) {
    const entries = [];
    let after: string | null = null;
    do {
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const page: any = (await request(ENTRIES_QUERY, { type: CHARACTER_TYPE, after })).metaobjects;
      for (const n of page.nodes) entries.push({ id: n.id, handle: n.handle, birthday: n.birthday?.value ?? null, birth_month: n.birth_month?.value ?? null, birth_day: n.birth_day?.value ?? null });
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    const rows = birthdayBackfillPlan(entries);
    const set = rows.filter((r) => r.action === "set");
    console.log(`\nBirthday backfill: ${set.length} to set, ${rows.filter((r) => r.action === "skip_filled").length} already filled, ${rows.filter((r) => r.action === "skip_unparsed").length} unparsed.`);
    for (const r of rows.filter((x) => x.action === "skip_unparsed")) console.log(`  unparsed ${r.handle}: ${JSON.stringify(r.birthday)}`);
    if (apply) {
      if (store && !store.some((f) => f.key === "birth_month") && !plan.create.some((f) => f.key === "birth_month")) throw new Error("birth_month is missing; add the fields first.");
      for (const r of set) {
        const data = await request(UPDATE_ENTRY, { id: r.id, metaobject: { fields: [{ key: "birth_month", value: String(r.month) }, { key: "birth_day", value: String(r.day) }] } });
        const errs = data.metaobjectUpdate.userErrors;
        if (errs.length) console.log(`  ${r.handle}: ${JSON.stringify(errs)}`);
      }
      console.log(`  backfill done.`);
    }
  }

  if (!apply) console.log("\nDry run only. Re-run with --apply after the owner approves the plan.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
