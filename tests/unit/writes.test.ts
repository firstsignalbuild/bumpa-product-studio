import { describe, expect, it } from "vitest";
import { collectChanges, detectConflicts, planWrites, planRestore, liveImpact, METAFIELDS_SET_LIMIT } from "../../app/lib/domain/writePlan";
import { runSteps, executeStep, TransportError, type AdminClient, type GraphQLResult } from "../../app/lib/domain/executor";
import { fillSelected, ranksFromOrder } from "../../app/lib/domain/variants";
import { pocket } from "../helpers";

const ok = (key: string): GraphQLResult => ({ data: { [key]: { userErrors: [] } } });
const payloadKey = (q: string) =>
  q.includes("productVariantsBulkUpdate") ? "productVariantsBulkUpdate" : q.includes("metafieldsDelete") ? "metafieldsDelete" : q.includes("metafieldsSet") ? "metafieldsSet" : "productUpdate";

function scripted(responses: ((q: string) => GraphQLResult | Promise<GraphQLResult>)[]): AdminClient & { calls: string[] } {
  const calls: string[] = [];
  let i = 0;
  return {
    calls,
    async request(q) {
      calls.push(payloadKey(q));
      const r = responses[Math.min(i++, responses.length - 1)];
      return r(q);
    },
  };
}

describe("write planning", () => {
  it("only plans the exact changed fields, grouped per mutation", () => {
    const p = pocket();
    const six = p.variants.slice(16, 22).map((v) => v.id);
    const changes = collectChanges(p, { tagline: "New headline" }, fillSelected({}, six, "sku", "PB-X"));
    expect(changes).toHaveLength(7);
    const steps = planWrites(p, changes);
    expect(steps.map((s) => s.kind)).toEqual(["metafieldsSet", "variantsBulkUpdate"]);
    const v = steps[1].variables as { variants: { id: string; inventoryItem: { sku: string } }[] };
    expect(v.variants).toHaveLength(6);
    expect(v.variants[0]).toEqual({ id: six[0], inventoryItem: { sku: "PB-X" } });
    expect(steps[1].query).toContain("allowPartialUpdates: false");
  });

  it("chunks metafieldsSet at 25 and uses null compareDigest for create-only intent", () => {
    const p = pocket();
    const order = p.variants.map((v) => v.id).reverse();
    const changes = collectChanges(p, {}, ranksFromOrder(order, {}));
    const steps = planWrites(p, changes);
    expect(steps).toHaveLength(Math.ceil(90 / METAFIELDS_SET_LIMIT));
    const first = (steps[0].variables as { metafields: { compareDigest: string | null; type: string }[] }).metafields;
    expect(first).toHaveLength(25);
    expect(first[0].compareDigest).toBeNull();
    expect(first[0].type).toBe("number_integer");
  });

  it("uses the stored compareDigest when the metafield exists", () => {
    const p = pocket();
    p.metafieldDigests = { tagline: "abc" };
    const steps = planWrites(p, collectChanges(p, { tagline: "x" }, {}));
    expect((steps[0].variables as { metafields: { compareDigest: string }[] }).metafields[0].compareDigest).toBe("abc");
  });

  it("barcode edits keep secondary barcodes and leading zeros", () => {
    const p = pocket();
    p.variants[0].barcodes = ["111", "222"];
    const steps = planWrites(p, collectChanges(p, {}, { [p.variants[0].id]: { barcode: "00123" } }));
    expect((steps[0].variables as { variants: { barcodes: { value: string }[] }[] }).variants[0].barcodes).toEqual([{ value: "00123" }, { value: "222" }]);
  });

  it("refuses read-only and forbidden fields", () => {
    const p = pocket();
    expect(() => collectChanges(p, { tags: "x" }, {})).toThrow(/read-only/);
  });

  it("clearing a metafield plans a delete, never an empty set", () => {
    const p = pocket();
    const steps = planWrites(p, collectChanges(p, { tagline: "" }, {}));
    expect(steps.map((s) => s.kind)).toEqual(["metafieldsDelete"]);
  });

  it("A10: detects a native edit made while Studio was open", () => {
    const p = pocket();
    const changes = collectChanges(p, { tagline: "Studio value" }, { [p.variants[0].id]: { price: "5.99" } });
    const current = pocket();
    current.metafields.tagline = "Edited in Shopify";
    current.variants[0].price = "4.990";
    const conflicts = detectConflicts(changes, current);
    expect(conflicts).toEqual([expect.objectContaining({ fieldId: "tagline", current: "Edited in Shopify", proposed: "Studio value" })]);
  });

  it("A13: unknown publication is treated as potentially live", () => {
    expect(liveImpact({ status: "ACTIVE", publications: null })).toBe("potentially_live");
    expect(liveImpact({ status: "DRAFT", publications: null })).toBe("not_live");
    expect(liveImpact(pocket())).toBe("live");
  });

  it("restore only applies where current still equals the job output", () => {
    const p = pocket();
    const changes = collectChanges(p, { tagline: "A", short_pitch: "B" }, {});
    const after = pocket();
    after.metafields.tagline = "A";
    after.metafields.short_pitch = "someone else";
    const { steps, skipped } = planRestore(after, changes);
    expect(skipped.map((s) => s.fieldId)).toEqual(["short_pitch"]);
    expect((steps[0].variables as { metafields: { value: string }[] }).metafields[0].value).toBe("Tiny prints. Big personalities.");
  });
});

describe("executor", () => {
  const noSleep = { sleep: async () => {}, random: () => 0.5 };

  it("A11: second of three batches fails; retry only touches the unfinished one", async () => {
    const p = pocket();
    const changes = collectChanges(p, {}, ranksFromOrder(p.variants.slice(0, 60).map((v) => v.id), {}));
    const steps = planWrites(p, changes);
    expect(steps).toHaveLength(3);
    const client = scripted([
      () => ok("metafieldsSet"),
      () => ({ data: { metafieldsSet: { userErrors: [{ field: ["metafields", "0"], message: "Value is invalid", code: "INVALID_VALUE" }] } } }),
      () => ok("metafieldsSet"),
    ]);
    const first = await runSteps(client, steps, noSleep);
    expect(first.counts).toMatchObject({ saved: 2, failed: 1 });
    expect(first.results[1]).toMatchObject({ status: "failed", attempts: 1 });
    const saved = new Set(first.results.filter((r) => r.status === "saved").map((r) => r.stepId));
    const retryClient = scripted([() => ok("metafieldsSet")]);
    const second = await runSteps(retryClient, steps, { ...noSleep, alreadySaved: saved });
    expect(retryClient.calls).toHaveLength(1);
    expect(second.results[0].stepId).toBe(steps[1].id);
  });

  it("retries throttling with backoff but never retries invalid input", async () => {
    const p = pocket();
    const [step] = planWrites(p, collectChanges(p, { tagline: "x" }, {}));
    const throttled: GraphQLResult = { errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] };
    const c1 = scripted([() => throttled, () => throttled, () => ok("metafieldsSet")]);
    expect(await executeStep(c1, step, noSleep)).toMatchObject({ status: "saved", attempts: 3 });
    const c2 = scripted([() => ({ data: { metafieldsSet: { userErrors: [{ message: "bad", code: "INVALID_VALUE" }] } } })]);
    expect(await executeStep(c2, step, noSleep)).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("checks GraphQL errors on HTTP 200 and maps stale digests to conflicts", async () => {
    const p = pocket();
    const [step] = planWrites(p, collectChanges(p, { tagline: "x" }, {}));
    const c1 = scripted([() => ({ errors: [{ message: "Access denied for metafieldsSet field" }] })]);
    expect(await executeStep(c1, step, noSleep)).toMatchObject({ status: "failed" });
    const c2 = scripted([() => ({ data: { metafieldsSet: { userErrors: [{ message: "stale", code: "STALE_OBJECT" }] } } })]);
    expect(await executeStep(c2, step, noSleep)).toMatchObject({ status: "conflicted" });
  });

  it("re-reads an uncertain outcome before retrying so it never double-commits", async () => {
    const p = pocket();
    const [step] = planWrites(p, collectChanges(p, { tagline: "x" }, {}));
    const client = scripted([() => Promise.reject(new TransportError("socket hang up", null))]);
    const r = await executeStep(client, step, { ...noSleep, verify: async () => true });
    expect(r).toMatchObject({ status: "saved" });
    expect(client.calls).toHaveLength(1);
  });

  it("A16: stops further work when permission is revoked mid-job", async () => {
    const p = pocket();
    const steps = planWrites(p, collectChanges(p, {}, ranksFromOrder(p.variants.slice(0, 60).map((v) => v.id), {})));
    let allowed = 1;
    const client = scripted([() => ok("metafieldsSet")]);
    const r = await runSteps(client, steps, { ...noSleep, authorize: async () => allowed-- > 0 });
    expect(r.counts).toMatchObject({ saved: 1, skipped: 2 });
    expect(client.calls).toHaveLength(1);
  });
});
