import { Suspense } from "react";
import { getProductsResponse } from "@/app/api/products/route";
import { AppShell } from "@/components/app-shell/app-shell";
import { ProductWorkbench } from "@/components/app-shell/lazy-workbenches";
import { getOrganizationRolePermissionsSnapshot } from "@/lib/accounts/role-permissions-server";
import { getCurrentUserFromSignedCookie } from "@/lib/auth/session";
import type { RolePermissionMap } from "@/lib/accounts/permissions";
import type { ProductListItem, ProductListSummary } from "@/lib/products/types";
import { cookies, headers } from "next/headers";

const workspaceScopeCookieName = "amazon_bulk_ad_workspace_scope";

type DashboardInitialData = {
  workspaceId: string;
  products: ProductListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    pageCount: number;
  };
  summary: ProductListSummary;
};

type DashboardUser = NonNullable<Awaited<ReturnType<typeof getCurrentUserFromSignedCookie>>>;

function readWorkspaceId(value: string | undefined) {
  if (!value) return "default";

  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as { workspaceId?: unknown };
    return typeof parsed.workspaceId === "string" && parsed.workspaceId.trim()
      ? parsed.workspaceId.trim()
      : "default";
  } catch {
    return "default";
  }
}

async function getDashboardInitialData(
  user: DashboardUser,
  permissions: Promise<RolePermissionMap>,
): Promise<DashboardInitialData | null> {
  const [requestHeaders, cookieStore] = await Promise.all([headers(), cookies()]);

  const workspaceId = readWorkspaceId(cookieStore.get(workspaceScopeCookieName)?.value);
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  const request = new Request(
    `${protocol}://${host}/api/products?page=1&pageSize=20&detail=list&includeSummary=true`,
    {
      headers: {
        cookie: cookieStore.toString(),
        "x-workspace-id": workspaceId,
      },
    },
  );
  const response = await getProductsResponse(request, { user, permissions });

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as {
    products?: ProductListItem[];
    pagination?: DashboardInitialData["pagination"];
    summary?: ProductListSummary;
  };

  if (!payload.pagination || !payload.summary || !Array.isArray(payload.products)) {
    return null;
  }

  return {
    workspaceId,
    products: payload.products,
    pagination: payload.pagination,
    summary: payload.summary,
  };
}

// Skeleton shown while the product list query streams in. The AppShell frame
// (sidebar + header) is already painted at this point, so only the workbench
// area shows a placeholder — the user sees the page shell immediately.
function ProductWorkbenchSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="rounded-lg border border-border bg-white p-5 shadow-sm">
        <div className="h-4 w-40 animate-pulse rounded bg-surface-muted" />
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="h-24 animate-pulse rounded-md bg-surface-muted" />
          <div className="h-24 animate-pulse rounded-md bg-surface-muted" />
          <div className="h-24 animate-pulse rounded-md bg-surface-muted" />
        </div>
      </div>
      <div className="rounded-lg border border-border bg-white p-5 shadow-sm">
        <div className="h-4 w-52 animate-pulse rounded bg-surface-muted" />
        <div className="mt-4 space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-12 animate-pulse rounded-md bg-surface-muted" />
          ))}
        </div>
      </div>
    </div>
  );
}

async function DashboardWorkbench({
  user,
  permissions,
}: {
  user: DashboardUser;
  permissions: RolePermissionMap;
}) {
  const initialData = await getDashboardInitialData(user, Promise.resolve(permissions));
  return <ProductWorkbench initialData={initialData ?? undefined} />;
}

export default async function DashboardPage() {
  // Auth + permissions are needed to render the AppShell chrome and are cheap;
  // keep them here. The products query is deferred into the Suspense child so
  // the frame and skeleton stream first and the table fills in when ready.
  const user = await getCurrentUserFromSignedCookie();
  const rolePermissionsSnapshot = user
    ? await getOrganizationRolePermissionsSnapshot(user.organizationId)
    : null;
  const permissions = rolePermissionsSnapshot?.permissions;

  return (
    <AppShell
      title="产品管理"
      subtitle="商品资料、竞品 ASIN、供应商与尺寸重量的统一工作台"
      initialUser={user}
      initialRolePermissions={permissions ?? null}
    >
      <Suspense fallback={<ProductWorkbenchSkeleton />}>
        {user && permissions ? (
          <DashboardWorkbench user={user} permissions={permissions} />
        ) : (
          <ProductWorkbench />
        )}
      </Suspense>
    </AppShell>
  );
}
