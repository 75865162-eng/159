import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Server-side disk cache for product list thumbnails.
 *
 * Thumbnails are immutable 160x160 webp objects keyed by a FileObject id. The
 * first request pulls the bytes from the configured storage driver (R2/S3) and
 * persists them on the server disk; every later request is served from disk
 * without any cross-border object-store round trip.
 *
 * The cache root is configurable via THUMB_CACHE_DIR so production can point
 * it at a persistent directory that survives release swaps. It defaults to
 * uploads/thumb-cache (gitignored) for local development.
 */

const inFlight = new Map<string, Promise<Buffer>>();

function getCacheRoot() {
  const configured = process.env.THUMB_CACHE_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? "uploads", "thumb-cache");
}

function isSafeFileId(fileId: string) {
  // FileObject ids are cuids (alphanumerics). Reject anything else so the
  // cache path can never escape the cache root.
  return /^[A-Za-z0-9_-]+$/.test(fileId);
}

function getCacheFilePath(fileId: string) {
  if (!isSafeFileId(fileId)) {
    throw new Error("Invalid thumbnail file id.");
  }
  return path.join(getCacheRoot(), `${fileId}.webp`);
}

async function readCached(fileId: string): Promise<Buffer | null> {
  try {
    return await readFile(getCacheFilePath(fileId));
  } catch {
    return null;
  }
}

async function writeCached(fileId: string, buffer: Buffer): Promise<void> {
  const target = getCacheFilePath(fileId);
  await mkdir(path.dirname(target), { recursive: true });
  // Write to a temp file first, then rename, so a concurrent reader never
  // observes a partially written cache file.
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, buffer);
  await rename(temp, target);
}

/**
 * Return thumbnail bytes, serving from the local disk cache when present and
 * otherwise loading them once via `loader` and persisting the result.
 * Concurrent requests for the same fileId share a single loader call.
 */
export async function getOrLoadThumbnail(fileId: string, loader: () => Promise<Buffer>): Promise<Buffer> {
  if (!isSafeFileId(fileId)) {
    throw new Error("Invalid thumbnail file id.");
  }

  const cached = await readCached(fileId);
  if (cached) {
    return cached;
  }

  const pending = inFlight.get(fileId);
  if (pending) {
    return pending;
  }

  const task = (async () => {
    // A second cache check avoids duplicate writes when another request
    // finished populating the cache between our first check and here.
    const raced = await readCached(fileId);
    if (raced) {
      return raced;
    }
    const buffer = await loader();
    await writeCached(fileId, buffer);
    return buffer;
  })();

  inFlight.set(fileId, task);
  try {
    return await task;
  } finally {
    if (inFlight.get(fileId) === task) {
      inFlight.delete(fileId);
    }
  }
}
