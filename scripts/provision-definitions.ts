// Provision the NEW metafield definitions (and the media_placement metaobject
// type) from the field registry. Additive only: it never changes or deletes an
// existing definition, never touches custom.variant_group, and uses the
// `custom` namespace only.
//
// Dry run by default. Writes need BOTH --apply and an allowlisted dev shop:
//   STUDIO_ALLOWED_SHOPS=bumpa-redirect-dev.myshopify.com \
//   npm run provision -- --shop=bumpa-redirect-dev.myshopify.com          # dry run
//   npm run provision -- --shop=bumpa-redirect-dev.myshopify.com --apply  # writes
// Limit either run to one definition with --only=<owner>.<key>, e.g. --only=variant.gallery

import { FIELDS } from "../app/lib/domain/fields";
import { liveGateway } from "../app/lib/server/liveGateway.server";
import { schemaDryRun } from "../app/lib/server/schema.server";
import { arg, assertShopAllowed } from "./guard";

const CREATE_DEF = `mutation StudioDefinitionCreate($definition: MetafieldDefinitionInput!) {
  metafieldDefinitionCreate(definition: $definition) { createdDefinition { id } userErrors { field message code } }
}`;
const CREATE_MO_DEF = `mutation StudioMetaobjectDefinitionCreate($definition: MetaobjectDefinitionCreateInput!) {
  metaobjectDefinitionCreate(definition: $definition) { metaobjectDefinition { id } userErrors { field message code } }
}`;

async function main() {
  const shop = assertShopAllowed(arg("shop"));
  const apply = arg("apply") === "true";
  const { unauthenticated } = await import("../app/shopify.server");
  const { admin } = await unauthenticated.admin(shop);
  const gw = liveGateway(shop, admin);
  const plan = await schemaDryRun(gw);

  console.log(`Schema dry run for ${shop}`);
  for (const r of plan.rows) console.log(`  ${r.action.padEnd(7)} ${r.owner}.custom.${r.key} (${r.status}) store: ${r.store}`);
  if (plan.conflicts.length) {
    console.log("\nConflicts (never auto-resolved):");
    for (const c of plan.conflicts) console.log(`  - ${c}`);
  }
  const only = arg("only");
  const toCreate = only ? plan.toCreate.filter((d) => `${d.owner}.${d.key}` === only) : plan.toCreate;
  if (only && !toCreate.length) throw new Error(`${only} is not in the list of definitions to create.`);
  console.log(`\n${toCreate.length} definition(s) to create${only ? ` (limited to ${only})` : ""}.`);
  if (!apply) {
    console.log("Dry run only. Re-run with --apply after the owner approves the plan.");
    return;
  }

  // Optional fields Bumpa Built has not confirmed are skipped unless asked for.
  const OPTIONAL = new Set(["collectible_number", "rarity"]);
  const includeOptional = arg("include-optional") === "true";
  for (const d of toCreate) {
    if (d.key === "variant_group") continue;
    if (OPTIONAL.has(d.key) && !includeOptional) {
      console.log(`  skipped ${d.owner}.custom.${d.key} (optional; pass --include-optional once confirmed)`);
      continue;
    }
    if (d.owner === "metaobject") {
      const r = await gw.client.request(CREATE_MO_DEF, {
        definition: {
          type: "media_placement",
          name: "Media placement",
          access: { storefront: "PUBLIC_READ" },
          fieldDefinitions: [
            { key: "role", name: "Role", type: "single_line_text_field", required: true, validations: [{ name: "choices", value: JSON.stringify(["hero", "alternate", "lifestyle", "scale", "detail", "packaging"]) }] },
            { key: "media", name: "Media", type: "file_reference", required: true },
            { key: "variants", name: "Variants", type: "list.variant_reference" },
          ],
        },
      });
      console.log(`  media_placement: ${JSON.stringify(r.data ?? r.errors)}`);
      continue;
    }
    const f = FIELDS.find((x) => x.source.kind === "metafield" && x.source.key === d.key && (x.owner === d.owner || (x.owner === "family" && d.owner === "product")));
    const validations = f?.choices ? [{ name: "choices", value: JSON.stringify(f.choices) }] : [];
    const r = await gw.client.request(CREATE_DEF, {
      definition: {
        namespace: "custom",
        key: d.key,
        name: f?.label ?? d.key,
        type: d.type,
        ownerType: d.owner === "variant" ? "PRODUCTVARIANT" : "PRODUCT",
        validations,
        // Restricted (wholesale) fields are not exposed to the storefront.
        access: { storefront: f?.audience === "public" ? "PUBLIC_READ" : "NONE" },
      },
    });
    console.log(`  ${d.owner}.custom.${d.key}: ${JSON.stringify(r.data ?? r.errors)}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
