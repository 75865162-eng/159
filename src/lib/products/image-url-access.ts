export type ProductImageScope = { workspaceId: string; accountId: string; marketplace: string };

/**
 * Stable URL for a product detail image. It is derived only from the immutable
 * FileObject id (plus the tenant/workspace scope), so the browser can key its
 * HTTP cache on it and reuse the bytes across preview reopens. Presigned object
 * URLs cannot be used here because their signature changes on every issuance.
 */
export function productImageUrl(fileId: string, scope: ProductImageScope) {
  const params = new URLSearchParams({ workspaceId: scope.workspaceId });
  if (scope.accountId) params.set("accountId", scope.accountId);
  if (scope.marketplace) params.set("marketplace", scope.marketplace);
  return `/api/products/images/${encodeURIComponent(fileId)}?${params.toString()}`;
}

export function normalizeProductImageFileIds(value: unknown, maxFileIds: number) {
  if (!Array.isArray(value)) return [];
  const fileIds = [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))];
  return fileIds.length <= maxFileIds ? fileIds : [];
}

export function hasAuthorizedProductImageFiles(requestedFileIds: string[], authorizedFileIds: string[]) {
  return requestedFileIds.length > 0
    && requestedFileIds.length === authorizedFileIds.length
    && requestedFileIds.every((fileId) => authorizedFileIds.includes(fileId));
}
