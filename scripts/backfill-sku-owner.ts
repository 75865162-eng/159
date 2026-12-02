/**
 * Backfill the immutable SKU ownership anchors on ProductRecord:
 *   - createdById   := userId of DataChangeVersion.version = 1 for that SKU
 *   - currentOwnerId := account id(s) resolved from the server-derived current
 *                       owner name within the organization
 *
 * Usage (from repo root, with .env loaded):
 *   node --import tsx scripts/backfill-sku-owner.ts                 # dry-run
 *   node --import tsx scripts/backfill-sku-owner.ts --write         # apply
 *   node --import tsx scripts/backfill-sku-owner.ts --write --org <organizationId>
 *
 * Dry-run is the default; nothing is written unless --write is passed.
 */
import { prisma } from "../src/lib/db/prisma";

const args = process.argv.slice(2);
const write = args.includes("--write");
const orgIndex = args.indexOf("--org");
const organizationId =
  (orgIndex >= 0 ? args[orgIndex + 1] : undefined)?.trim() ||
  process.env.ERP_ORGANIZATION_ID?.trim() ||
  process.env.SELECTION_ORGANIZATION_ID?.trim() ||
  "";

if (!organizationId) {
  console.error("organizationId is required. Pass --org <id> or set ERP_ORGANIZATION_ID.");
  process.exit(1);
}

function splitNames(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(/[、,，;；]/u)
    .map((part) => part.trim())
    .filter(Boolean);
}

async function main() {
  const records = await prisma.productRecord.findMany({
    where: { organizationId },
    select: {
      id: true,
      sku: true,
      createdById: true,
      currentOwnerId: true,
      currentOwner: true,
      selectionOwner: true,
    },
    orderBy: { sku: "asc" },
  });

  // All org members by name, for name -> id resolution.
  const members = await prisma.organizationMember.findMany({
    where: { organizationId },
    select: { userId: true, user: { select: { name: true, status: true } } },
  });
  const nameToIds = new Map<string, string[]>();
  for (const member of members) {
    if (member.user.status !== "active") continue;
    const ids = nameToIds.get(member.user.name) ?? [];
    ids.push(member.userId);
    nameToIds.set(member.user.name, ids);
  }

  // version = 1 creation author per SKU.
  const firstVersions = await prisma.dataChangeVersion.findMany({
    where: { organizationId, entityType: "product", version: 1 },
    select: { entityId: true, userId: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  const creatorBySku = new Map<string, string>();
  for (const version of firstVersions) {
    if (!version.entityId || !version.userId) continue;
    // First (earliest) version-1 record wins for a given SKU.
    if (!creatorBySku.has(version.entityId)) {
      creatorBySku.set(version.entityId, version.userId);
    }
  }

  type Change = {
    sku: string;
    createdById: string;
    currentOwnerId: string;
    creatorSource: string;
    ownerNames: string[];
    unresolvedOwners: string[];
  };
  const changes: Change[] = [];

  for (const record of records) {
    const createdById = record.createdById || creatorBySku.get(record.sku) || "";
    const ownerNames = splitNames(record.currentOwner || record.selectionOwner);
    const resolved = new Set<string>();
    const unresolved: string[] = [];
    for (const name of ownerNames) {
      const ids = nameToIds.get(name);
      if (ids && ids.length) {
        // Prefer a single deterministic id; multiple same-name members are rare.
        resolved.add(ids[0]);
      } else {
        unresolved.push(name);
      }
    }
    const currentOwnerId = Array.from(resolved).join("、");
    changes.push({
      sku: record.sku,
      createdById,
      currentOwnerId,
      creatorSource: record.createdById ? "already-set" : creatorBySku.has(record.sku) ? "version-1" : "MISSING",
      ownerNames,
      unresolvedOwners: unresolved,
    });
  }

  console.log(`organizationId=${organizationId}`);
  console.log(`records=${records.length}  mode=${write ? "WRITE" : "DRY-RUN"}`);
  console.log("--- preview (sku | createdById [source] | currentOwnerId | ownerNames | unresolved) ---");
  for (const change of changes) {
    console.log(
      `${change.sku} | ${change.createdById || "(empty)"} [${change.creatorSource}] | ${change.currentOwnerId || "(empty)"} | ${change.ownerNames.join("、") || "-"} | ${change.unresolvedOwners.join("、") || "-"}`,
    );
  }

  if (!write) {
    console.log("\nDRY-RUN only. Re-run with --write to apply.");
    return;
  }

  let updated = 0;
  for (const change of changes) {
    await prisma.productRecord.updateMany({
      where: { organizationId, sku: change.sku },
      data: { createdById: change.createdById, currentOwnerId: change.currentOwnerId },
    });
    updated += 1;
  }
  console.log(`\nUpdated ${updated} ProductRecord rows.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
