-- SKU-level edit permission: immutable ownership anchors.
-- Empty string means "not backfilled / unresolved"; ownership is decided from
-- these server-derived fields, never from client-supplied assignee names.
ALTER TABLE "ProductRecord"
  ADD COLUMN IF NOT EXISTS "createdById" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "currentOwnerId" TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "ProductRecord_organizationId_workspaceId_createdById_idx"
  ON "ProductRecord"("organizationId", "workspaceId", "createdById");
