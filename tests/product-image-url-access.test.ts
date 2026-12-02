import assert from "node:assert/strict";
import test from "node:test";
import { hasAuthorizedProductImageFiles, normalizeProductImageFileIds, productImageUrl } from "@/lib/products/image-url-access";

test("product image signing accepts a bounded, de-duplicated batch", () => {
  assert.deepEqual(normalizeProductImageFileIds(["file-1", " file-2 ", "file-1"], 100), ["file-1", "file-2"]);
  assert.deepEqual(normalizeProductImageFileIds(Array.from({ length: 101 }, (_, index) => `file-${index}`), 100), []);
});

test("product image signing rejects a batch with an unavailable file", () => {
  assert.equal(hasAuthorizedProductImageFiles(["file-1", "file-2"], ["file-1", "file-2"]), true);
  assert.equal(hasAuthorizedProductImageFiles(["file-1", "file-2"], ["file-1"]), false);
});

test("product image URL is stable and scoped so the browser can cache it", () => {
  const scope = { workspaceId: "ws-a", accountId: "acct-1", marketplace: "US" };
  const first = productImageUrl("file-abc", scope);
  const second = productImageUrl("file-abc", scope);
  assert.equal(first, second);
  assert.equal(first, "/api/products/images/file-abc?workspaceId=ws-a&accountId=acct-1&marketplace=US");
  assert.notEqual(first, productImageUrl("file-abc", { ...scope, workspaceId: "ws-b" }));
  assert.equal(productImageUrl("a/b c", { workspaceId: "ws", accountId: "", marketplace: "" }), "/api/products/images/a%2Fb%20c?workspaceId=ws");
});
