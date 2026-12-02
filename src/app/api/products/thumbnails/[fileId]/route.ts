import { NextResponse } from "next/server";
import { requireApiPermission } from "@/lib/auth/api-permissions";
import { prisma } from "@/lib/db/prisma";
import { getOrLoadThumbnail } from "@/lib/products/thumbnail-cache";
import { getStorageDriver } from "@/lib/storage";
import { workspaceScopeFromRequest } from "@/lib/workspace/scope";

export const runtime = "nodejs";

/**
 * Stable, browser-cacheable URL for a single product list thumbnail.
 *
 * The bytes are cached on the server disk on first access, so the browser-
 * visible URL never changes and repeated requests (including across releases)
 * never hit R2/S3 again. Large images and previews intentionally do not use
 * this route; they keep the signed direct URL path.
 */
export async function GET(request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  try {
    const permission = await requireApiPermission("products", "view", request);
    if (!permission.ok) {
      return permission.response;
    }

    const scope = workspaceScopeFromRequest(request);
    const { fileId } = await params;
    const fileObject = await prisma.fileObject.findFirst({
      where: {
        id: fileId,
        organizationId: permission.user.organizationId,
        workspaceId: scope.workspaceId,
      },
      select: { storageKey: true, mimeType: true },
    });
    if (!fileObject) {
      return NextResponse.json({ error: "商品缩略图不存在。" }, { status: 404 });
    }

    const buffer = await getOrLoadThumbnail(fileId, () => getStorageDriver().getBuffer(fileObject.storageKey));

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        "Content-Type": fileObject.mimeType || "image/webp",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "商品缩略图加载失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
