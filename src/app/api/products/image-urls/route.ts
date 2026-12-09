import { NextResponse } from "next/server";
import { getSessionUserSnapshotFromRequest } from "@/lib/auth/session";
import { roleCanPerformAction } from "@/lib/accounts/permissions";
import { getOrganizationRolePermissions } from "@/lib/accounts/role-permissions-server";
import { prisma } from "@/lib/db/prisma";
import { hasAuthorizedProductImageFiles, normalizeProductImageFileIds, productImageUrl } from "@/lib/products/image-url-access";
import { workspaceScopeFromRequest } from "@/lib/workspace/scope";

export const runtime = "nodejs";

// 客户端签名 URL 缓存的有效期。返回的 URL 现在是稳定的（只依赖不可变的
// fileId），因此到期后重新签发拿到的仍是同一 URL，浏览器缓存依然命中。
const signedUrlTtlSeconds = 600;
const maxFileIds = 100;

// 角色权限轻量缓存：看图是低敏感只读操作，权限变更不频繁，用短 TTL 内存缓存避免每次预览查库。
// 单实例部署缓存天然收敛；权限变更最多 TTL 后在本接口生效。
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

export async function POST(request: Request) {
  try {
    // 轻量身份：只验会话 cookie 的 HMAC 签名与有效期，不查 session 表。
    const user = getSessionUserSnapshotFromRequest(request);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const permissions = await getCachedRolePermissions(user.organizationId);
    if (!roleCanPerformAction(user.role, "products", "view", permissions)) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const body = (await request.json().catch(() => ({}))) as { fileIds?: unknown };
    const fileIds = normalizeProductImageFileIds(body.fileIds, maxFileIds);
    if (!fileIds.length || fileIds.length > maxFileIds) {
      return NextResponse.json({ error: `请提供 1 至 ${maxFileIds} 个图片文件。` }, { status: 400 });
    }

    const scope = workspaceScopeFromRequest(request, body as Record<string, unknown>);
    // 归属隔离底线：fileId 必须同时匹配组织 + 工作区 + 账号，查不到即拒绝，
    // 不泄露该 id 是否属于其他租户。这里替代了原来额外的 workspaceScope 存在性查询。
    const files = await prisma.fileObject.findMany({
      where: {
        id: { in: fileIds },
        organizationId: user.organizationId,
        workspaceId: scope.workspaceId,
        accountId: scope.accountId,
      },
      select: { id: true },
    });

    // Do not reveal whether a missing id belongs to another tenant or account.
    if (!hasAuthorizedProductImageFiles(fileIds, files.map((file) => file.id))) {
      return NextResponse.json({ error: "无权读取一个或多个商品图片。" }, { status: 403 });
    }

    // Stable, browser-cacheable URLs. The previous implementation issued a
    // fresh R2 presigned URL on every call; because the signature changes each
    // time, the browser could never reuse its HTTP cache and re-downloaded
    // every image from R2 on each preview open. These URLs depend only on the
    // immutable fileId and are served with a long immutable cache header.
    const expiresAt = new Date(Date.now() + signedUrlTtlSeconds * 1000).toISOString();
    // Preserve the caller's order. Prisma's `id IN (...)` does NOT guarantee
    // result order; the list prewarmer sends first-screen SKUs first so their
    // images are downloaded before off-screen rows. Returning in DB order broke
    // that priority (first SKU landed at index 20/72), so the client warmed the
    // wrong images first and opening a detail still had to download. Emit URLs
    // in the exact requested fileIds order instead.
    const fileById = new Map(files.map((file) => [file.id, file]));
    const urls = fileIds
      .filter((fileId) => fileById.has(fileId))
      .map((fileId) => ({ fileId, url: productImageUrl(fileId, scope) }));

    return NextResponse.json({ urls, expiresAt }, {
      headers: { "Cache-Control": "private, max-age=0, no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "商品图片链接签发失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
