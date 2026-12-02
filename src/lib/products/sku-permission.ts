import type { RolePermissionMap } from "@/lib/accounts/permissions";
import { roleCanPerformAction } from "@/lib/accounts/permissions";

/**
 * SKU-level edit authorization. This is a pure function shared by the write
 * path (server enforcement) and the detail endpoint (UI gating), so the two
 * can never drift.
 *
 * Ownership is decided ONLY from the immutable, server-derived anchors on the
 * persisted record — never from client-supplied assignee names. A submitter
 * cannot grant themselves access by writing their own name into currentOwner,
 * because the decision reads the *existing* record's anchors.
 */

/** 超级管理员角色 id（role-definitions.ts 中 owner = 超级管理员）。 */
export const SKU_SUPER_ADMIN_ROLE = "owner";

/** 主管口径（已与用户确认）：主管 + 仓库主管 + 运营经理。 */
export const SKU_SUPERVISOR_ROLES: ReadonlySet<string> = new Set([
  "operations_supervisor",
  "warehouse_supervisor",
  "operations_manager",
]);

export type SkuOwnerAnchors = {
  createdById?: string | null;
  currentOwnerId?: string | null;
};

export type SkuActor = {
  id: string;
  role?: string | null;
};

export type SkuEditDenyReason = "no_role_permission" | "not_owner";

export type SkuEditDecision =
  | { canEdit: true }
  | { canEdit: false; reason: SkuEditDenyReason };

/**
 * Decide whether `actor` may modify an existing SKU.
 *
 * Precondition: the actor must still hold role-level `products:edit`; this
 * function never widens access beyond the existing role model. On top of that,
 * one of the record-level ownership conditions must hold.
 */
export function canEditSku(
  actor: SkuActor,
  rolePermissions: RolePermissionMap | null | undefined,
  anchors: SkuOwnerAnchors,
): SkuEditDecision {
  if (!roleCanPerformAction(actor.role ?? undefined, "products", "edit", rolePermissions)) {
    return { canEdit: false, reason: "no_role_permission" };
  }

  const role = actor.role ?? "";
  if (role === SKU_SUPER_ADMIN_ROLE) return { canEdit: true };
  if (SKU_SUPERVISOR_ROLES.has(role)) return { canEdit: true };
  if (anchors.createdById && actor.id === anchors.createdById) return { canEdit: true };
  if (anchors.currentOwnerId && actor.id === anchors.currentOwnerId) return { canEdit: true };

  return { canEdit: false, reason: "not_owner" };
}

export const SKU_EDIT_DENY_MESSAGE: Record<SkuEditDenyReason, string> = {
  no_role_permission: "没有商品编辑权限。",
  not_owner: "仅创建人、超级管理员、主管或当前负责人可以修改此商品。",
};

/**
 * Shared so that both the route-level role check and the record-level
 * enforcement inside saveProductAggregate throw the same error type and are
 * translated to the same 403 response.
 */
export class ProductWritePermissionError extends Error {
  constructor(action: "create" | "edit", detail?: string) {
    super(
      detail ??
        (action === "create"
          ? "当前账号没有新增商品的权限。"
          : "当前账号没有编辑该商品的权限。"),
    );
    this.name = "ProductWritePermissionError";
  }
}
