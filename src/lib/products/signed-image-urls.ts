"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type SignedUrlEntry = { url: string; expiresAt: number; scopeKey: string };
type SignedUrlResponse = { urls?: Array<{ fileId: string; url: string }>; expiresAt?: string; error?: string };

const urlCache = new Map<string, SignedUrlEntry>();
const refreshSkewMs = 30_000;
let queuedFileIds = new Set<string>();
let queuedRequests: Array<{ fileIds: string[]; resolve: (urls: Map<string, string>) => void; reject: (error: unknown) => void }> = [];
let batchScheduled = false;

function getScopeHeaders() {
  try {
    const raw = window.localStorage.getItem("amazon_bulk_ad_workspace_scope");
    const scope = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    return {
      "Content-Type": "application/json",
      ...(typeof scope.workspaceId === "string" && scope.workspaceId ? { "x-workspace-id": scope.workspaceId } : {}),
      ...(typeof scope.accountId === "string" && scope.accountId ? { "x-account-id": scope.accountId } : {}),
      ...(typeof scope.marketplace === "string" && scope.marketplace ? { "x-marketplace": scope.marketplace } : {}),
    };
  } catch {
    return { "Content-Type": "application/json" };
  }
}

export async function refreshProductImageUrls(fileIds: string[]) {
  const uniqueIds = [...new Set(fileIds.map((id) => id.trim()).filter(Boolean))];
  if (!uniqueIds.length) return new Map<string, string>();

  const headers = getScopeHeaders();
  const scopeKey = JSON.stringify(headers);
  const response = await fetch("/api/products/image-urls", {
    method: "POST",
    headers,
    body: JSON.stringify({ fileIds: uniqueIds }),
  });
  const data = await response.json().catch(() => ({})) as SignedUrlResponse;
  if (!response.ok || !data.urls || !data.expiresAt) {
    throw new Error(data.error || "商品图片链接签发失败。");
  }

  const expiresAt = new Date(data.expiresAt).getTime();
  const result = new Map<string, string>();
  for (const item of data.urls) {
    urlCache.set(item.fileId, { url: item.url, expiresAt, scopeKey });
    result.set(item.fileId, item.url);
  }
  return result;
}

// Reuse valid URLs so reopening a preview can use the browser image cache.
// Explicit refresh remains available for failed or expired links.
export async function getProductImageUrls(fileIds: string[]) {
  const ids = [...new Set(fileIds.map((id) => id.trim()).filter(Boolean))];
  const scopeKey = JSON.stringify(getScopeHeaders());
  const result = new Map<string, string>();
  const missing: string[] = [];
  for (const id of ids) {
    const entry = urlCache.get(id);
    if (entry && entry.scopeKey === scopeKey && entry.expiresAt > Date.now() + refreshSkewMs) {
      result.set(id, entry.url);
    } else {
      missing.push(id);
    }
  }
  if (missing.length) {
    const fresh = await refreshProductImageUrls(missing);
    fresh.forEach((url, id) => result.set(id, url));
  }
  return result;
}

function queueProductImageUrlRefresh(fileIds: string[]) {
  const uniqueIds = [...new Set(fileIds.map((id) => id.trim()).filter(Boolean))];
  if (!uniqueIds.length) return Promise.resolve(new Map<string, string>());

  return new Promise<Map<string, string>>((resolve, reject) => {
    uniqueIds.forEach((id) => queuedFileIds.add(id));
    queuedRequests.push({ fileIds: uniqueIds, resolve, reject });
    if (batchScheduled) return;
    batchScheduled = true;
    queueMicrotask(async () => {
      const requests = queuedRequests;
      const ids = [...queuedFileIds];
      queuedRequests = [];
      queuedFileIds = new Set();
      batchScheduled = false;
      try {
        const urls = await refreshProductImageUrls(ids);
        for (const request of requests) {
          request.resolve(new Map(request.fileIds.flatMap((id) => urls.has(id) ? [[id, urls.get(id)!] as const] : [])));
        }
      } catch (error) {
        requests.forEach((request) => request.reject(error));
      }
    });
  });
}

// IDs whose detail image has already been warmed in this browser session.
// Keyed by scope so a workspace/account switch can warm again under the new scope.
const warmedDetailImages = new Set<string>();
// Keep Image objects alive until they settle; otherwise GC can drop the
// onload/onerror callback and stall the batch's Promise.all.
const prefetchImageRefs = new Set<HTMLImageElement>();
const PREFETCH_BATCH_SIZE = 50;

/**
 * Warm the browser HTTP cache for product detail images in the background.
 *
 * Detail images are served from stable, immutable URLs (see image-url-access),
 * so once an image has been fetched here, opening that SKU later reuses the
 * cached bytes instead of hitting the server again. This is intentionally
 * best-effort and low-priority: callers should schedule it during idle time.
 */
export async function prefetchProductDetailImages(fileIds: Array<string | undefined>): Promise<void> {
  if (typeof window === "undefined") return;

  const scopeKey = JSON.stringify(getScopeHeaders());
  const ids = [...new Set(fileIds.map((id) => id?.trim()).filter((id): id is string => Boolean(id)))];
  const fresh = ids.filter((id) => !warmedDetailImages.has(`${scopeKey}::${id}`));
  if (!fresh.length) return;

  // Reserve before awaiting so concurrent product loads don't duplicate work.
  fresh.forEach((id) => warmedDetailImages.add(`${scopeKey}::${id}`));

  try {
    for (let start = 0; start < fresh.length; start += PREFETCH_BATCH_SIZE) {
      const batch = fresh.slice(start, start + PREFETCH_BATCH_SIZE);
      const urls = await getProductImageUrls(batch);
      // Creating an Image and setting src issues a real request that populates
      // the browser HTTP cache; the immutable header keeps it for subsequent opens.
      await Promise.all([...urls.values()].map((url) => new Promise<void>((resolve) => {
        const image = new window.Image();
        const settle = () => {
          prefetchImageRefs.delete(image);
          resolve();
        };
        image.onload = settle;
        image.onerror = settle;
        prefetchImageRefs.add(image);
        image.src = url;
      })));
    }
  } catch {
    // Best-effort: release reservations so a later idle pass can retry.
    fresh.forEach((id) => warmedDetailImages.delete(`${scopeKey}::${id}`));
  }
}

export function useProductImageUrls(fileIds: Array<string | undefined>) {
  const fileIdsKey = fileIds.filter((id): id is string => Boolean(id?.trim())).map((id) => id.trim()).join("|");
  const normalizedIds = useMemo(() => fileIdsKey ? [...new Set(fileIdsKey.split("|"))] : [], [fileIdsKey]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const refresh = useCallback(async (ids = normalizedIds) => {
    const next = await queueProductImageUrlRefresh(ids);
    setUrls((current) => ({ ...current, ...Object.fromEntries(next) }));
    setError("");
  }, [normalizedIds]);

  useEffect(() => {
    const now = Date.now();
    const cached = normalizedIds.filter((id) => {
      const entry = urlCache.get(id);
      return entry && entry.expiresAt > now + refreshSkewMs;
    });
    if (cached.length) {
      setUrls((current) => ({ ...current, ...Object.fromEntries(cached.map((id) => [id, urlCache.get(id)!.url])) }));
    }
    const missing = normalizedIds.filter((id) => !cached.includes(id));
    if (missing.length) void refresh(missing).catch((requestError) => {
      setError(requestError instanceof Error ? requestError.message : "商品图片链接签发失败。");
    });
  }, [normalizedIds, refresh]);

  return { urls, refresh, error };
}
