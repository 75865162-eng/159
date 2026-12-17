import assert from "node:assert/strict";
import test from "node:test";
import { mergeProductFieldsOnConflict } from "@/lib/products/product-field-merge";
import type { Product } from "@/lib/products/types";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "record", sku: "0030", revision: 1, chineseName: "商品", englishName: "Product", asin: "", developer: "",
    purchasePrice: 0, status: "pending", supplierName: "", supplierUrl: "", specs: "", purchaseLeadTime: "", createdAt: "2026-10-20T00:00:00Z",
    keywords: "", note: "", cancelReason: "", hsCode: "", images: [], competitorAsins: [], productWeightG: 0, packageWeightG: 0,
    productSizeCm: { length: 0, width: 0, height: 0 }, packageSizeCm: { length: 0, width: 0, height: 0 },
    ...overrides,
  } as Product;
}

test("three-way merge keeps both users edits on different fields", () => {
  const base = makeProduct({ revision: 24, chineseName: "原名", englishName: "OldName" });
  const form = makeProduct({ revision: 24, chineseName: "陈爱盈改的中文名", englishName: "OldName" });
  const latest = makeProduct({ revision: 26, chineseName: "原名", englishName: "卢云1改的英文名" });

  const { product, changedKeys } = mergeProductFieldsOnConflict({ base, form, latest });

  assert.equal(product.chineseName, "陈爱盈改的中文名");
  assert.equal(product.englishName, "卢云1改的英文名");
  assert.ok(changedKeys.includes("chineseName"));
  assert.ok(!changedKeys.includes("englishName"));
  // Server-owned fields come from latest, never from the stale client form.
  assert.equal(product.revision, 26);
  assert.equal(product.id, "record");
});

test("three-way merge: untouched nested arrays keep the server latest", () => {
  const base = makeProduct({ revision: 5, competitorAsins: ["A"] });
  const form = makeProduct({ revision: 5, competitorAsins: ["A"], note: "我加了备注" });
  const latest = makeProduct({ revision: 7, competitorAsins: ["A", "B", "C"], note: "" });

  const { product, changedKeys } = mergeProductFieldsOnConflict({ base, form, latest });

  assert.deepEqual(product.competitorAsins, ["A", "B", "C"]);
  assert.equal(product.note, "我加了备注");
  assert.ok(changedKeys.includes("note"));
  assert.ok(!changedKeys.includes("competitorAsins"));
});

test("three-way merge: when both users edit the same field, the submitting user wins", () => {
  const base = makeProduct({ revision: 3, chineseName: "原名" });
  const form = makeProduct({ revision: 3, chineseName: "我的改动" });
  const latest = makeProduct({ revision: 4, chineseName: "别人改动" });

  const { product } = mergeProductFieldsOnConflict({ base, form, latest });
  assert.equal(product.chineseName, "我的改动");
});

test("three-way merge never takes server-owned keys from the client form", () => {
  const base = makeProduct({ revision: 2 });
  const form = makeProduct({ revision: 2, id: "client-forged", createdAt: "1999-01-01T00:00:00Z" } as Partial<Product>);
  const latest = makeProduct({ revision: 9, id: "server-id", createdAt: "2026-01-01T00:00:00Z" });

  const { product, changedKeys } = mergeProductFieldsOnConflict({ base, form, latest });
  assert.equal(product.id, "server-id");
  assert.equal(product.createdAt, "2026-01-01T00:00:00Z");
  assert.ok(!changedKeys.includes("id"));
  assert.ok(!changedKeys.includes("createdAt"));
});
