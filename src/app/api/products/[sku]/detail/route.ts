import { NextResponse } from "next/server";
import { requireApiPermission } from "@/lib/auth/api-permissions";
import { getProductDetail } from "@/lib/products/product-detail-service";
import { workspaceScopeFromRequest } from "@/lib/workspace/scope";
import { prisma } from "@/lib/db/prisma";
import { canEditSku, SKU_EDIT_DENY_MESSAGE } from "@/lib/products/sku-permission";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ sku: string }> }) {
  try {
    const permission = await requireApiPermission("products", "view", request);
    if (!permission.ok) {
      return permission.response;
    }

    const { user } = permission;
    const { sku } = await params;
    const scope = workspaceScopeFromRequest(request);
    const detail = await getProductDetail({
      organizationId: user.organizationId,
      workspaceId: scope.workspaceId,
      sku: sku.trim(),
    });

    if (!detail) {
      return NextResponse.json({ error: "商品不存在。" }, { status: 404 });
    }

    // Record-level edit authorization, computed from the same pure function
    // that enforces writes. Exposed to the UI only for gating the save button;
    // the server remains authoritative on every write.
    const anchors = await prisma.productRecord.findUnique({
      where: {
        organizationId_workspaceId_sku: {
          organizationId: user.organizationId,
          workspaceId: scope.workspaceId,
          sku: sku.trim(),
        },
      },
      select: { createdById: true, currentOwnerId: true },
    });
    const rolePermissions = await import("@/lib/accounts/role-permissions-server").then((module) =>
      module.getOrganizationRolePermissions(user.organizationId),
    );
    const decision = canEditSku(
      { id: user.id, role: user.role },
      rolePermissions,
      {
        createdById: anchors?.createdById,
        currentOwnerId: anchors?.currentOwnerId,
      },
    );
    const permissions = decision.canEdit
      ? decision
      : { ...decision, message: SKU_EDIT_DENY_MESSAGE[decision.reason] };

    return NextResponse.json(
      { ...detail, permissions },
      {
        headers: {
          // The editor uses this as its authoritative optimistic-lock baseline.
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load product detail.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
