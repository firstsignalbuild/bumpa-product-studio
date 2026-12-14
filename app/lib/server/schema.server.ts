// Schema dry run: compare the field registry with the store's actual
// definitions and produce the additive plan. Read-only. Provisioning is a
// separate, approved step (scripts/provision-definitions.ts, --apply required).

import { FIELDS } from "../domain/fields";
import type { StudioGateway } from "./gateway";

export interface DryRunRow {
  owner: string;
  key: string;
  label: string;
  status: string;
  store: string;
  action: "none" | "create" | "blocked";
}

export async function schemaDryRun(gateway: StudioGateway): Promise<{ rows: DryRunRow[]; conflicts: string[]; toCreate: { owner: string; key: string; type: string }[] }> {
  const defs = await gateway.definitions();
  const byKey = new Map(defs.metafields.map((d) => [`${d.owner}:${d.key}`, d]));
  const rows: DryRunRow[] = [];
  const conflicts: string[] = [];
  const toCreate: { owner: string; key: string; type: string }[] = [];
  const seen = new Set<string>();
  for (const f of FIELDS) {
    if (f.source.kind !== "metafield") continue;
    const owner = f.owner === "family" ? "product" : f.owner;
    const k = `${owner}:${f.source.key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const d = byKey.get(k);
    if (d) {
      if (d.type !== f.type) {
        // Never change the type of a populated field in place.
        conflicts.push(`custom.${f.source.key} (${owner}) is ${d.type} in the store but ${f.type} in the field map. Keep the store type.`);
        rows.push({ owner, key: f.source.key, label: f.label, status: f.status, store: `${d.type}, ${d.count} values, storefront ${d.storefrontAccess}`, action: "blocked" });
      } else {
        rows.push({ owner, key: f.source.key, label: f.label, status: f.status, store: `${d.type}, ${d.count} values, storefront ${d.storefrontAccess}`, action: "none" });
      }
      if (f.audience !== "public" && d.storefrontAccess === "PUBLIC_READ") conflicts.push(`custom.${f.source.key} is storefront public read but the field map treats it as ${f.audience}.`);
    } else if (f.status === "new") {
      rows.push({ owner, key: f.source.key, label: f.label, status: f.status, store: "missing", action: "create" });
      toCreate.push({ owner, key: f.source.key, type: f.type });
    } else {
      rows.push({ owner, key: f.source.key, label: f.label, status: f.status, store: "missing (expected to exist)", action: "blocked" });
      conflicts.push(`custom.${f.source.key} (${owner}) is mapped as existing but was not found.`);
    }
  }
  for (const d of defs.metafields) {
    if (d.key === "variant_group") conflicts.push("custom.variant_group exists and duplicates custom.category. Studio never reads or writes it; retire it after readers move.");
  }
  if (!defs.metaobjectTypes.includes("media_placement")) toCreate.push({ owner: "metaobject", key: "media_placement", type: "metaobject_definition" });
  return { rows, conflicts, toCreate };
}
