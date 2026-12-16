/**
 * Server-authoritative SKU allocation for "new product" forms.
 *
 * Problem: the browser used to compute the next SKU with nextSku(products) over
 * the *current page* (default 20 rows). Two colleagues opening a new form at
 * the same time both saw the same max+1 number, filled in different data, and
 * the second save collided (409) or, from the user's perspective, replaced the
 * first person's work. Front-end counting can never be correct: it has no view
 * of the full dataset and no cross-user coordination.
 *
 * Solution: allocation happens on the server inside a single transaction that
 * takes a PostgreSQL advisory lock for the (org, workspace) scope. We read ALL
 * persisted SKUs plus all still-valid reservations, compute the next free SKU,
 * and insert a short-lived reservation row. The unique key on (scope, sku) is
 * the final guard. An unsubmitted form's slot expires after TTL and becomes
 * allocatable again, so abandoned forms never burn SKUs permanently.
 */
import type { PrismaClient } from "@prisma/client";
import { nextSku } from "@/components/products/product-workbench-utils";

export const DEFAULT_SKU_RESERVATION_TTL_MS = 30 * 60_000;

/**
 * Pure helper: choose the next SKU from the union of persisted SKUs and active
 * reservations. Extracted so the "full dataset, not a page" and "skip already
 * reserved" rules can be unit-tested without a database.
 */
export function pickNextReservedSku(persistedSkus: string[], reservedSkus: string[]): string {
  return nextSku([...persistedSkus, ...reservedSkus].map(sku => ({ sku })));
}

/** Advisory lock key: one lock stream per tenant workspace. */
function lockKey(organizationId: string, workspaceId: string) {
  return `product-sku-allocation:${organizationId}:${workspaceId}`;
}

export type AllocateSkuInput = {
  prisma: PrismaClient;
  organizationId: string;
  workspaceId: string;
  ownerUserId: string;
  now?: Date;
  ttlMs?: number;
};

type SkuAllocationTx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

export type AllocateSkuInTxInput = {
  organizationId: string;
  workspaceId: string;
  ownerUserId: string;
  now?: Date;
  ttlMs?: number;
};

/**
 * Allocate a fresh SKU inside an existing transaction. This is the shared core
 * used both by the standalone allocate-sku endpoint and by the save path when a
 * new-product draft collides with an already-persisted SKU (see POST /api/products).
 * The advisory lock is transaction-scoped, so it serializes with other allocators
 * and is held until the caller's transaction commits.
 */
export async function allocateSkuInTx(
  tx: SkuAllocationTx,
  input: AllocateSkuInTxInput,
): Promise<{ sku: string; expiresAt: Date }> {
  const { organizationId, workspaceId, ownerUserId } = input;
  const now = input.now ?? new Date();
  const ttlMs = input.ttlMs ?? DEFAULT_SKU_RESERVATION_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttlMs);

  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(
      hashtextextended(${lockKey(organizationId, workspaceId)}, 0)
    )
  `;

  // Abandoned forms: drop expired slots so their SKU can be reused.
  await tx.productSkuReservation.deleteMany({
    where: {
      organizationId,
      workspaceId,
      expiresAt: { lte: now },
    },
  });

  // Small bounded retry: with the advisory lock this normally succeeds first
  // try. A retry only matters if another process outside this lock inserted
  // the same SKU in the narrow window between our read and insert.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [persisted, reserved] = await Promise.all([
      tx.productRecord.findMany({
        where: { organizationId, workspaceId },
        select: { sku: true },
      }),
      tx.productSkuReservation.findMany({
        where: { organizationId, workspaceId, expiresAt: { gt: now } },
        select: { sku: true },
      }),
    ]);
    const sku = pickNextReservedSku(persisted.map(row => row.sku), reserved.map(row => row.sku));

    try {
      await tx.productSkuReservation.create({
        data: { organizationId, workspaceId, sku, ownerUserId, expiresAt },
      });
      return { sku, expiresAt };
    } catch (error) {
      // Prisma P2002 = unique constraint (scope, sku). Recompute and retry.
      const isUniqueViolation =
        typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
      if (!isUniqueViolation || attempt === 4) throw error;
    }
  }
  // Unreachable, but keeps the compiler honest about the loop's return path.
  throw new Error("Unable to allocate SKU after retries");
}

/**
 * Atomically allocate and reserve a fresh SKU. Safe under concurrent callers:
 * the advisory lock serializes allocators within a scope, and the unique key
 * rejects any duplicate that slip through.
 */
export async function allocateSkuForNewProduct(input: AllocateSkuInput): Promise<{ sku: string; expiresAt: Date }> {
  return input.prisma.$transaction((tx) => allocateSkuInTx(tx, input));
}

/**
 * Release a reservation once its product has been saved. Idempotent: it is safe
 * to call for edits (which have no reservation) or for an already-expired slot.
 * Must be called inside the save transaction so allocation→persist is atomic.
 */
export async function releaseSkuReservation(
  tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0],
  input: { organizationId: string; workspaceId: string; sku: string },
) {
  await tx.productSkuReservation.deleteMany({
    where: {
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      sku: input.sku,
    },
  });
}
