# SKU 级编辑权限设计（加固化字段方案）

> 目标：SKU 只有**创建人 / 超级管理员 / 主管 / 当前负责人**可以修改，其他人保存按钮置灰且服务端拒绝（403）。
> 原则：最小改动、沿用现有调用链、不设计兼容层。责任人一律用**账号 ID**固化，不用中文名字符串做鉴权。

---

## 一、根因回顾（为什么要做）

- 0027 被覆盖：安琪（选品号，role=`developer`）与钟雅清同角色，系统只做角色级校验 `existingRecord && !canEditProducts`，developer 有 `products:edit` 即可改任意 SKU，无记录级校验。
- 现有 `ProductRecord.userId` 是**最后修改人**（每次 `saveProductAggregate` 都被 `createProductRecordData` 重置为 `input.user.id`），不能当创建人用。
- `selectionOwner`/`currentOwner` 存中文名字符串，重名/改名会失效，不能做鉴权锚点。

## 二、数据契约变更（唯一的表结构改动）

`ProductRecord` 新增两个**不可变 / 权威**字段，由系统写入、前端与保存链路均不接受覆盖：

| 字段 | 类型 | 写入时机 | 说明 |
|---|---|---|---|
| `createdById` | String | 仅 `create` 时写入 = 当前用户 ID | 真正的创建人，`update` 时永不改动 |
| `currentOwnerId` | String? | 每次保存时由 `currentOwner` 姓名解析出的账号 ID | 当前负责人的账号锚点；解析不到存 null |

- `schema.prisma` 加两列 + 一个索引 `@@index([organizationId, workspaceId, createdById])`。
- 新增一个 Prisma migration（DDL：`ADD COLUMN`，可空 / 带默认值，不锁表）。
- **不动**现有 `userId`、`selectionOwner`、`currentOwner` 等字段的语义或前端展示，零回归。

> 为什么不用 `userId`：它是最后修改人，语义已固化且多处依赖，改它风险大。新增字段是最小且隔离的做法。

## 三、权限判定（唯一权威函数）

新增 `src/lib/products/sku-permission.ts`，单一函数：

```
canEditSku(user, rolePermissions, record): boolean
```

放行条件（任一满足）：
1. `user.id === record.createdById` —— 创建人
2. `user.role === "owner"` —— 超级管理员（角色表里 owner=超级管理员）
3. `user.role ∈ {"operations_supervisor", "warehouse_supervisor", "operations_manager"}` —— 主管口径（**待你确认是否含后两个**）
4. `record.currentOwnerId && user.id === record.currentOwnerId` —— 当前负责人
5. 前置门槛：仍须具备角色级 `products:edit`，否则一律拒绝（不放宽）

同时 `user.organizationId`、`workspaceId` 必须与 record 一致（沿用现有 `assertWorkspaceAccess`）。

## 四、服务端强制点（写链路）

统一在 `src/lib/products/product-aggregate-service.ts` 的 `saveProductAggregate` 入口做校验，**一处覆盖所有写入口**，避免逐个补丁：

| 写入口 | 现状 | 改造后 |
|---|---|---|
| `POST /api/products`（主编辑保存） | 角色级校验 | 走 `saveProductAggregate` 时追加记录级校验 |
| `/api/products/[sku]/video-plan` | 无记录级校验 | 同上，自动覆盖 |
| `/api/audit/versions`（版本恢复） | 系统操作 | 主管/超管可恢复；普通创建人不可借恢复绕过 → 恢复走独立开关 |
| `scripts/erp-cli` products upsert | 本地 CLI，绑定组织成员 | CLI 显式传 `actor`，同样校验 |
| `scripts/selection-pipeline` create | 系统建单 | 新建（无 existingRecord），创建人=actor，放行 |
| `scripts/backfill-product-image-assets` | 系统回填 | 系统任务，加 `bypassSkuPermission` 显式标记 |

- `existingRecord` 存在时才做记录级校验；新建（`!existingRecord`）仍只要求 `products:create`。
- 拒绝时抛 `ProductWritePermissionError("edit")`，沿用现有 403 响应与文案，不新增错误码。
- **关键防绕过**：`createdById`、`currentOwnerId` 从 record 读取，不接受客户端 `product` payload 注入；`createProductRecordData` 里覆盖写入。

## 五、回填（历史 32 个 SKU）

一次性迁移脚本 `scripts/backfill-sku-owner.ts`（服务器执行，走项目 prisma 实例）：

- `createdById` := 该 SKU `DataChangeVersion` 中 `version=1` 的 `userId`（已验证 0027=钟雅清 `u-...-18`、0031 同为钟雅清）。
- `currentOwnerId` := 按 `currentOwner`/`selectionOwner` 姓名去 `User.name` 精确匹配（4 个名字全部 1:1 命中：Super Admin 有 2 个 id → 取管理账号、庄余冰、钟雅清、陈爱盈）。
- 先 dry-run 打印映射与冲突，再 `--write`。
- 结果示例：0027 创建人=钟雅清、当前负责人=钟雅清 → 安琪（覆盖者）将无法再改 0027。

## 六、前端（保存按钮置灰 + 提示）

- 后端在 `GET /api/products/[sku]`（详情接口）返回 `permissions: { canEdit: boolean, reason?: string }`，复用第三节的同一判定函数（前后端同一套规则，避免两套逻辑漂移）。
- `ProductEditor` 的 `canEdit` 由原来的 `canEditProducts`（纯角色级）改为 `canEditProducts && detail.permissions.canEdit`。
- 保存按钮 `disabled` 已绑定 `!canEdit`（`product-workbench.tsx:2218`），无需改结构；`title` 显示具体原因（"仅创建人/主管/当前负责人可修改"）。
- 新建商品、SHOW edit 权限但非负责人：可查看、可导出，按钮置灰。
- 服务端已返回 403 时，前端弹错沿用 `editorError` 展示（现有链路）。

## 七、验收闭环（改→部署→真实执行→等待→服务端验收）

1. 本地：schema 改 + migration + 判定函数 + 写链路 + 详情接口 + 前端 + 回填脚本，`npm run typecheck` 通过。
2. Push GitHub（你已授权），部署到 `159.75.203.221` production。
3. 服务端：执行 migration + 回填脚本（dry-run → write）。
4. 真实业务验收（用真实账号）：
   - 钟雅清（创建人/负责人）登录 → 0027 保存按钮可用、可保存 ✓
   - 安琪（非负责人）登录 → 0027 按钮置灰，直接调 API 返回 403 ✓
   - 主管账号登录 → 0027 可改 ✓
   - 超管登录 → 0027 可改 ✓
   - 0027 现状（木制儿童弓箭套装）不被测试改动
5. 核对审计：`createdById`/`currentOwnerId` 正确落库，无异常 outbox。

## 八、风险与回滚

- **风险**：历史 `currentOwner` 若姓名后期变更，回填后 `currentOwnerId` 可能过期 → 提供管理端"重置负责人锚点"入口（后续），或由保存时按姓名重解析兜底。
- **风险**：`Super Admin` 姓名对应 2 个账号 id → 回填时取 bootstrap 管理账号，其余同名账号不影响（超管本就按 role=owner 放行）。
- **回滚**：migration 可逆（drop 两列），判定函数与前端改动可独立 revert；不改业务主链路数据结构。

## 九、最终决策（已拍板 2026-12-02）

1. **主管口径**：含 `operations_supervisor` + `warehouse_supervisor` + `operations_manager`（三类都算）。
2. **版本恢复**：统一走 `canEditSku`，创建人本人可以通过版本恢复（创建本就是放行条件之一），不再单独禁止。
3. **流转按钮**：保留（非负责人可见可流转，仅保存按钮置灰）。
4. **部署目标**：生产服务器 `159.75.203.221`（aecob.com，真实数据所在）；走应急旁路发布，发布时一并执行 migration + 回填（dry-run 确认后 write）。
5. **SKU 排序**：产品列表主排序改为 `sku DESC, createdAt DESC`（同批发布）。

## 十、实现核对表（已完成）

- [x] `prisma/schema.prisma` + migration `20261202170000_add_product_sku_owner_anchors`
- [x] `src/lib/products/sku-permission.ts`（canEditSku + ProductWritePermissionError + 主管集合）
- [x] `product-record-repository.ts`（固化锚点写入，姓名→组织成员ID解析）
- [x] `product-aggregate-service.ts`（写链路记录级强制）
- [x] 三个写入口传 skuPermission：products POST / video-plan PUT / audit-versions POST（含 403 分支）
- [x] detail 接口返回 permissions（canEdit + 中文 message）
- [x] 前端保存按钮置灰 + title 显示具体原因（流转按钮保留）
- [x] `scripts/backfill-sku-owner.ts`（dry-run/write）
- [x] 本地 typecheck 通过；canEditSku 9 场景验证全部通过
