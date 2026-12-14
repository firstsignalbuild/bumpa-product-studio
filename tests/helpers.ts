import { BRANDS, DIVISIONS, FAMILIES, buildFixtureProducts, POCKET_BIPPITS_ID } from "../fixtures/devstore";
import type { CatalogContext, ProductRecord } from "../app/lib/domain/types";

export function ctx(overrides: Partial<CatalogContext> = {}): CatalogContext {
  return { families: FAMILIES, brands: BRANDS, divisions: DIVISIONS, skuIndex: new Map(), skuIndexComplete: true, ...overrides };
}

export function pocket(): ProductRecord {
  return structuredClone(buildFixtureProducts().find((p) => p.id === POCKET_BIPPITS_ID)!);
}

export function product(id: string): ProductRecord {
  return structuredClone(buildFixtureProducts().find((p) => p.id === id)!);
}
