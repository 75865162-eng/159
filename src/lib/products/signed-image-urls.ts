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

// Detail images are warmed through one shared, concurrency-limited queue. A
// full page of SKUs therefore never turns into dozens of simultaneous R2
// downloads; only a small number are in flight at once. Tasks queued by
// scrolling (visible) jump ahead of background batch work.
const PREFETCH_CONCURRENCY = 4;
type WarmTask = { fileId: string; scopeKey: string; visible: boolean };
const warmQueue: WarmTask[] = [];
let activeWarms = 0;

// Reuse a still-valid signed URL. Batching the refresh through the shared queue
// collapses a burst of concurrent warms into a single API/DB round trip.
async function getWarmImageUrl(fileId: string, scopeKey: string) {
  const cached = urlCache.get(fileId);
  if (cached && cached.scopeKey === scopeKey && cached.expiresAt > Date.now() + refreshSkewMs) {
    return cached.url;
  }
  const urls = await queueProductImageUrlRefresh([fileId]);
  return urls.get(fileId);
}

async function warmOneImage(fileId: string, scopeKey: string): Promise<void> {
  const key = `${scopeKey}::${fileId}`;
  if (warmedDetailImages.has(key)) return;
  warmedDetailImages.add(key); // reserve before awaiting so concurrent passes don't duplicate
  try {
    const url = await getWarmImageUrl(fileId, scopeKey);
    if (!url) return;
    // Setting src issues a real request that fills the browser HTTP cache;
    // the immutable header keeps it for every later SKU open.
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
  } catch {
    warmedDetailImages.delete(key); // release so a later idle pass can retry
  }
}

function drainWarmQueue() {
  while (activeWarms < PREFETCH_CONCURRENCY && warmQueue.length) {
    // Visible tasks jump the queue so scrolling always warms the image the
    // user is about to open ahead of background batch work.
    let pick = 0;
    for (let i = 1; i < warmQueue.length; i += 1) {
      if (warmQueue[i].visible && !warmQueue[pick].visible) {
        pick = i;
        break;
      }
    }
    const [task] = warmQueue.splice(pick, 1);
    activeWarms += 1;
    void warmOneImage(task.fileId, task.scopeKey).finally(() => {
      activeWarms -= 1;
      drainWarmQueue();
    });
  }
}

function enqueueDetailImageWarm(fileIds: Array<string | undefined>, visible: boolean) {
  if (typeof window === "undefined") return;
  const scopeKey = JSON.stringify(getScopeHeaders());
  for (const raw of fileIds) {
    const fileId = raw?.trim();
    if (!fileId) continue;
    const key = `${scopeKey}::${fileId}`;
    if (warmedDetailImages.has(key)) continue; // already downloading or done
    const queued = warmQueue.find((task) => task.scopeKey === scopeKey && task.fileId === fileId);
    if (queued) {
      // A row just scrolled into view: upgrade its queued background task so
      // it jumps ahead of the rest of the page's idle batch.
      if (visible) queued.visible = true;
      continue;
    }
    warmQueue.push({ fileId, scopeKey, visible });
  }
  drainWarmQueue();
}

/**
 * Warm detail images for SKUs that just scrolled into view. These tasks are
 * high priority and jump ahead of any background batch work.
 */
export function warmVisibleProductDetailImages(fileIds: Array<string | undefined>): void {
  enqueueDetailImageWarm(fileIds, true);
}

/**
 * Best-effort background warm of a page's detail images. Callers should run
 * this during idle time, after the visible page has fully rendered. Priority
 * tasks queued by scrolling always take precedence over this work.
 */
export function prefetchProductDetailImages(fileIds: Array<string | undefined>): void {
  enqueueDetailImageWarm(fileIds, false);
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
