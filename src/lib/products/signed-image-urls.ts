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

// Detail images (the 300-700KB originals shown in the editor preview) are
// warmed only AFTER the user opens a SKU. Warming them from the list caused a
// full page of large downloads plus many URL-signing requests. When a detail
// opens we sign every fileId in ONE request (populating urlCache so the image
// components don't sign individually) and then fill the browser HTTP cache
// with a small, concurrency-limited batch. Immutable URLs keep the bytes for
// later opens, so clicking "view large image" is instant.
const warmedDetailImages = new Set<string>();
// Keep Image objects alive until they settle; otherwise GC can drop the
// onload/onerror callback and stall a batch.
const prefetchImageRefs = new Set<HTMLImageElement>();
const PREWARM_CONCURRENCY = 4;

async function loadImageIntoCache(url: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const image = new window.Image();
    const settle = () => {
      prefetchImageRefs.delete(image);
      resolve();
    };
    image.onload = settle;
    image.onerror = settle;
    prefetchImageRefs.add(image);
    image.src = url;
  });
}

/**
 * Sign and warm all of a SKU's detail images in one shot. Called once when the
 * detail panel finishes loading. Best-effort: failures release their key so a
 * later open can retry.
 */
export function prewarmDetailImages(fileIds: Array<string | undefined>): void {
  if (typeof window === "undefined") return;
  const scopeKey = JSON.stringify(getScopeHeaders());
  const ids = [...new Set(fileIds.map((id) => id?.trim()).filter((id): id is string => Boolean(id)))];
  const fresh = ids.filter((id) => {
    const cached = urlCache.get(id);
    const alreadyWarm = warmedDetailImages.has(`${scopeKey}::${id}`);
    return !alreadyWarm && !(cached && cached.scopeKey === scopeKey && cached.expiresAt > Date.now() + refreshSkewMs);
  });
  if (!fresh.length) return;

  // Reserve every id before awaiting so overlapping opens never duplicate work.
  fresh.forEach((id) => warmedDetailImages.add(`${scopeKey}::${id}`));

  // One signing request for the whole SKU; this also fills urlCache so the
  // mounted image components reuse the URL instead of signing one-by-one.
  void refreshProductImageUrls(fresh).then(async (urls) => {
    const queue = [...urls.values()];
    const failures: string[] = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const url = queue[cursor++];
        try {
          await loadImageIntoCache(url);
        } catch {
          failures.push(url);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PREWARM_CONCURRENCY, queue.length) }, worker));
    if (failures.length) {
      // Release failed ids so a later open can retry them.
      for (const [id, url] of urls) {
        if (failures.includes(url)) warmedDetailImages.delete(`${scopeKey}::${id}`);
      }
    }
  }).catch(() => {
    fresh.forEach((id) => warmedDetailImages.delete(`${scopeKey}::${id}`));
  });
}

/**
 * Warm the preview (1600px) variants of a batch of images while the list is
 * idle. These are the main image + competitor hot variants collected by the
 * lightweight list query (warmFileIds). Signing goes through the same batched
 * endpoint as detail images; URLs are cached in urlCache and marked in
 * warmedDetailImages, so a later detail open skips them automatically and only
 * warms the originals. Best-effort: failures release their key for a retry.
 */
export function prewarmPreviewImages(fileIds: Array<string | undefined>): void {
  if (typeof window === "undefined") return;
  const scopeKey = JSON.stringify(getScopeHeaders());
  const ids = [...new Set(fileIds.map((id) => id?.trim()).filter((id): id is string => Boolean(id)))];
  const fresh = ids.filter((id) => {
    const cached = urlCache.get(id);
    const alreadyWarm = warmedDetailImages.has(`${scopeKey}::${id}`);
    return !alreadyWarm && !(cached && cached.scopeKey === scopeKey && cached.expiresAt > Date.now() + refreshSkewMs);
  });
  if (!fresh.length) return;

  fresh.forEach((id) => warmedDetailImages.add(`${scopeKey}::${id}`));

  void (async () => {
    const failures: string[] = [];
    // The signing endpoint caps at 100 fileIds per request; chunk to stay within.
    for (let offset = 0; offset < fresh.length; offset += 100) {
      const chunk = fresh.slice(offset, offset + 100);
      try {
        const urls = await refreshProductImageUrls(chunk);
        const queue = [...urls.values()];
        let cursor = 0;
        const worker = async () => {
          while (cursor < queue.length) {
            const url = queue[cursor++];
            try {
              await loadImageIntoCache(url);
            } catch {
              failures.push(url);
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(PREWARM_CONCURRENCY, queue.length) }, worker));
      } catch {
        chunk.forEach((id) => failures.push(id));
      }
    }
    if (failures.length) {
      for (const id of fresh) {
        const cached = urlCache.get(id);
        if (cached && failures.includes(cached.url)) warmedDetailImages.delete(`${scopeKey}::${id}`);
      }
    }
  })();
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
