import { NextResponse } from "next/server";
import { getSessionUserSnapshotFromRequest } from "@/lib/auth/session";
import { roleCanPerformAction } from "@/lib/accounts/permissions";
import { getOrganizationRolePermissions } from "@/lib/accounts/role-permissions-server";
import { prisma } from "@/lib/db/prisma";
import { getOrLoadThumbnail } from "@/lib/products/thumbnail-cache";
import { getStorageDriver } from "@/lib/storage";
import { workspaceScopeFromRequest } from "@/lib/workspace/scope";

export const runtime = "nodejs";

/**
 * Stable, browser-cacheable URL for a single product detail image (thumb,
 * preview or original derivative).
 *
 * Unlike the R2 presigned URLs issued by /api/products/image-urls — whose
 * signature changes on every call and therefore can never be reused as a
 * browser cache key — this URL depends only on the immutable FileObject id.
 * The bytes are cached on the server disk after the first fetch, and the
 * response is marked immutable so the browser keeps it across preview
 * reopens and window restarts without a cross-border R2 round trip.
 *
 * Access is still checked on every uncached request: a signed-cookie identity
 * snapshot plus a short-lived role-permission cache, and a FileObject lookup
 * scoped to the tenant/workspace/account.
 */

// 权限轻量缓存：看图是低敏感只读操作，和 image-urls 保持同一策略，
// 避免每张图片都查库（详情页首次会并发拉多张图）。
const rolePermissionsTtlMs = 60_000;
type RolePermissions = Awaited<ReturnType<typeof getOrganizationRolePermissions>>;
const rolePermissionsCache = new Map<string, { permissions: RolePermissions; cachedAt: number }>();

async function getCachedRolePermissions(organizationId: string): Promise<RolePermissions> {
  const now = Date.now();
  const cached = rolePermissionsCache.get(organizationId);
  if (cached && now - cached.cachedAt < rolePermissionsTtlMs) {
    return cached.permissions;
  }
  const permissions = await getOrganizationRolePermissions(organizationId);
  rolePermissionsCache.set(organizationId, { permissions, cachedAt: now });
  return permissions;
}

export async function GET(request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    // 只验会话 cookie 的签名与有效期，不查 session 表。
    const user = getSessionUserSnapshotFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const permissions = await getCachedRolePermissions(user.organizationId);
    if (!roleCanPerformAction(user.role, "products", "view", permissions)) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const scope = workspaceScopeFromRequest(request);
    const { fileId } = await params;
    const fileObject = await prisma.fileObject.findFirst({
      where: {
        id: fileId,
        organizationId: user.organizationId,
        workspaceId: scope.workspaceId,
        accountId: scope.accountId,
      },
      select: { storageKey: true, mimeType: true },
    });
    if (!fileObject) {
      return NextResponse.json({ error: "商品图片不存在。" }, { status: 404 });
    }

    const buffer = await getOrLoadThumbnail(fileId, () => getStorageDriver().getBuffer(fileObject.storageKey));

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Type": fileObject.mimeType || "application/octet-stream",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "商品图片加载失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
