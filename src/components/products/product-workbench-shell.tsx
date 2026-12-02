import { useEffect, useState } from "react";
import { History, ImagePlus, LoaderCircle, RotateCcw, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { productStatusLabels, productStatusOptions, productStatusTones } from "@/data/products";
import { useVirtualRows } from "@/lib/hooks/use-virtual-rows";
import { getProductListImage } from "@/lib/products/image-assets";
import type { Product } from "@/lib/products/types";
import {
  formatAssigneeList,
  formatAssigneePreview,
  getCurrentWorkflowAssignee,
  isProductWorkflowOverdue,
  normalizeAssigneeList,
} from "@/lib/products/workflow";
import { type ProductFilters } from "./product-workbench-model";
import { LabeledInput } from "./product-workbench-fields";

function formatProductCreatedAtDisplay(value?: string): string | { dateText: string; timeText: string } {
  if (!value) return "--";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const dateText = date.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const timeText = date.toLocaleTimeString("zh-CN", {
    hour12: false,
  });

  return { dateText, timeText };
}

function productThumbnailUrl(fileId: string): string {
  const base = `/api/products/thumbnails/${encodeURIComponent(fileId)}`;
  try {
    const stored = window.localStorage.getItem("amazon_bulk_ad_workspace_scope");
    const scope = stored ? (JSON.parse(stored) as Record<string, unknown>) : {};
    const params = new URLSearchParams();
    if (typeof scope.workspaceId === "string" && scope.workspaceId) params.set("workspaceId", scope.workspaceId);
    if (typeof scope.accountId === "string" && scope.accountId) params.set("accountId", scope.accountId);
    if (typeof scope.marketplace === "string" && scope.marketplace) params.set("marketplace", scope.marketplace);
    const query = params.toString();
    return query ? `${base}?${query}` : base;
  } catch {
    return base;
  }
}

function ProductListThumbnail({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <ImagePlus className="h-5 w-5 text-muted" aria-label="暂无图片" />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      fetchPriority="low"
      className="h-full w-full object-contain"
      onError={() => setFailed(true)}
    />
  );
}

export function ProductFiltersBar({
  filters,
  opsAssigneeOptions,
  selectionOwnerOptions,
  designerAssigneeOptions,
  onChange,
  onReset,
  onSearch,
}: {
  filters: ProductFilters;
  opsAssigneeOptions: string[];
  selectionOwnerOptions: string[];
  designerAssigneeOptions: string[];
  onChange: (filters: ProductFilters) => void;
  onReset: () => void;
  onSearch?: () => void;
}) {
  const statusOptions = [
    { value: "all", label: "全部状态" },
    ...productStatusOptions,
    { value: "operations_progress", label: "运营进度" },
    { value: "overdue", label: "超期预警" },
  ];

  return (
    <div className="rounded-lg border border-border bg-surface-muted p-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1.2fr_0.8fr_0.7fr_0.7fr_0.7fr_0.9fr_0.8fr_0.9fr_auto]">
        <LabeledInput
          label="品名 / SKU / 关键词"
          value={filters.keyword}
          placeholder="搜索品名、SKU、关键词"
          onChange={(value) => onChange({ ...filters, keyword: value })}
        />
        <LabeledInput label="ASIN" value={filters.asin} placeholder="主 ASIN 或竞品 ASIN" onChange={(value) => onChange({ ...filters, asin: value })} />
        <FilterCheckboxMenu label="运营" value={filters.opsAssignees} options={opsAssigneeOptions} placeholder="全部运营" onChange={(value) => onChange({ ...filters, opsAssignees: value })} />
        <FilterCheckboxMenu label="选品" value={filters.selectionOwners} options={selectionOwnerOptions} placeholder="全部选品" onChange={(value) => onChange({ ...filters, selectionOwners: value })} />
        <FilterCheckboxMenu label="美工" value={filters.designerAssignees} options={designerAssigneeOptions} placeholder="全部美工" onChange={(value) => onChange({ ...filters, designerAssignees: value })} />
        <LabeledInput label="供应商名称" value={filters.supplierName} placeholder="供应商" onChange={(value) => onChange({ ...filters, supplierName: value })} />
        <label className="text-xs font-semibold text-muted">
          状态
          <select
            className="mt-1 h-10 w-full rounded-md border border-border bg-white px-3 text-sm text-foreground outline-none focus:border-brand"
            value={filters.status}
            onChange={(event) => onChange({ ...filters, status: event.target.value as ProductFilters["status"] })}
          >
            {statusOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <LabeledInput label="采购价格从" type="number" value={filters.minPrice} placeholder="5" onChange={(value) => onChange({ ...filters, minPrice: value })} />
          <LabeledInput label="到" type="number" value={filters.maxPrice} placeholder="10" onChange={(value) => onChange({ ...filters, maxPrice: value })} />
        </div>
        <div className="flex items-end gap-2">
          <Button className="h-10" size="icon" title="搜索" onClick={onSearch ?? (() => onChange({ ...filters }))}>
            <Search className="h-4 w-4" />
          </Button>
          <Button className="h-10" size="icon" title="重置" variant="secondary" onClick={onReset}>
            <RotateCcw className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function FilterCheckboxMenu({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  value: string[];
  options: string[];
  placeholder: string;
  onChange: (value: string[]) => void;
}) {
  const normalizedOptions = Array.from(new Set([...value, ...options].filter(Boolean)));
  const summary = value.length === 0 ? placeholder : value.length === 1 ? value[0] : `已选 ${value.length} 人`;

  function toggleOption(option: string) {
    onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option]);
  }

  return (
    <div className="relative text-xs font-semibold text-muted">
      <span>{label}</span>
      <details className="group mt-1">
        <summary className="flex h-10 cursor-pointer list-none items-center justify-between rounded-md border border-border bg-white px-3 text-sm font-medium text-foreground outline-none focus:border-brand [&::-webkit-details-marker]:hidden">
          <span className="truncate">{summary}</span>
          <span className="ml-2 text-xs text-muted">▾</span>
        </summary>
        <div className="absolute z-20 mt-1 max-h-64 w-full min-w-[160px] overflow-auto rounded-md border border-border bg-white p-2 shadow-lg">
          {normalizedOptions.length ? (
            normalizedOptions.map((option) => (
              <label key={option} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm font-medium text-foreground hover:bg-surface-muted">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand"
                  checked={value.includes(option)}
                  onChange={() => toggleOption(option)}
                />
                <span className="truncate">{option}</span>
              </label>
            ))
          ) : (
            <div className="px-2 py-2 text-sm font-medium text-muted">暂无可选人员</div>
          )}
          {value.length ? (
            <button type="button" className="mt-1 w-full rounded px-2 py-1.5 text-left text-sm font-semibold text-brand hover:bg-surface-muted" onClick={() => onChange([])}>
              清空选择
            </button>
          ) : null}
        </div>
      </details>
    </div>
  );
}

export function ProductTable({
  products,
  totalCount,
  loading,
  onOpenProduct,
  onOpenHistory,
  onPrefetchProduct,
}: {
  products: Product[];
  totalCount: number;
  loading?: boolean;
  onOpenProduct: (sku: string) => void;
  onOpenHistory: (product: Product) => void;
  onPrefetchProduct?: (sku: string) => void;
}) {
  const virtualRows = useVirtualRows<HTMLDivElement>({
    itemCount: products.length,
    rowHeight: 61,
    overscan: 6,
    enabled: products.length > 0,
  });
  const visibleProducts = products.slice(virtualRows.startIndex, virtualRows.endIndex);

  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-white">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <p className="text-sm font-bold text-foreground">筛选结果</p>
          {loading && products.length ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              正在更新
            </span>
          ) : null}
        </div>
        <span className="text-xs font-semibold text-muted">共 {totalCount.toLocaleString("zh-CN")} 个商品</span>
      </div>
      <div ref={virtualRows.containerRef} className="thin-scrollbar max-h-[min(68vh,720px)] overflow-auto">
        <table className="w-[1734px] table-fixed text-left text-sm [&_th]:overflow-hidden [&_tbody_td]:h-[61px] [&_tbody_td]:max-h-[61px] [&_tbody_td]:py-0 [&_tbody_td]:overflow-hidden [&_tbody_td]:align-middle [&_tbody_tr]:h-[61px] [&_tbody_tr]:max-h-[61px]">
          <colgroup>
            <col className="w-[84px]" />
            <col className="w-[96px]" />
            <col className="w-[160px]" />
            <col className="w-[112px]" />
            <col className="w-[92px]" />
            <col className="w-[104px]" />
            <col className="w-[96px]" />
            <col className="w-[84px]" />
            <col className="w-[84px]" />
            <col className="w-[140px]" />
            <col className="w-[130px]" />
            <col className="w-[160px]" />
            <col className="w-[180px]" />
            <col className="w-[140px]" />
            <col className="w-[72px]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-surface-muted text-xs text-muted">
            <tr>
              <th className="px-3 py-3">图片</th>
              <th className="px-3 py-3">SKU</th>
              <th className="px-3 py-3">品名</th>
              <th className="px-3 py-3">ASIN</th>
              <th className="px-3 py-3">采购价格</th>
              <th className="px-3 py-3">主状态</th>
              <th className="px-3 py-3">当前负责人</th>
              <th className="px-3 py-3">运营</th>
              <th className="px-3 py-3">美工</th>
              <th className="px-3 py-3">供应商名称</th>
              <th className="px-3 py-3">规格</th>
              <th className="px-3 py-3">创建日期</th>
              <th className="px-3 py-3">选品关键词</th>
              <th className="px-3 py-3">备注</th>
              <th className="px-3 py-3 text-right">版本</th>
            </tr>
          </thead>
          <tbody>
            {products.length > 0 ? (
              <>
                {virtualRows.beforeHeight > 0 ? (
                  <tr aria-hidden="true">
                    <td colSpan={15} style={{ height: `${virtualRows.beforeHeight}px`, padding: 0, border: 0 }} />
                  </tr>
                ) : null}
                {visibleProducts.map((product) => {
                  const listImage = getProductListImage(product);
                  // List thumbnails use a stable server-cached URL instead of a
                  // per-request R2 signed link. Large images/previews are untouched.
                  const imageSource = product.imageFileId ? productThumbnailUrl(product.imageFileId) : listImage;
                  const overdue = product.isOverdue ?? isProductWorkflowOverdue(product);

                  return (
                    <tr key={product.id} className="border-t border-border/70 align-middle hover:bg-surface-muted/60">
                      <td className="px-3">
                        <button
                          type="button"
                          className="flex h-[60px] w-[60px] items-center justify-center overflow-hidden rounded-md border border-border bg-surface-muted transition-colors hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                          title={`打开商品详情：${product.sku}`}
                          aria-label={`打开商品详情：${product.sku}`}
                          onClick={() => onOpenProduct(product.sku)}
                          onFocus={() => onPrefetchProduct?.(product.sku)}
                          onMouseEnter={() => onPrefetchProduct?.(product.sku)}
                        >
                          {imageSource ? (
                            <ProductListThumbnail src={imageSource} alt={product.chineseName} />
                          ) : (
                            <ImagePlus className="h-5 w-5 text-muted" />
                          )}
                        </button>
                      </td>
                      <td className="px-3">
                        <button
                          className="block max-w-full truncate text-left font-bold text-brand hover:text-brand-dark"
                          title={product.sku}
                          onClick={() => onOpenProduct(product.sku)}
                          onFocus={() => onPrefetchProduct?.(product.sku)}
                          onMouseEnter={() => onPrefetchProduct?.(product.sku)}
                        >
                          {product.sku}
                        </button>
                      </td>
                      <td className="px-3">
                        <div className="min-w-0 overflow-hidden">
                          <p className="truncate font-semibold text-foreground" title={product.chineseName || "--"}>{product.chineseName || "--"}</p>
                          <p className="mt-1 truncate text-xs text-muted" title={product.englishName || "--"}>{product.englishName || "--"}</p>
                        </div>
                      </td>
                      <td className="px-3 font-mono text-xs">
                        <p className="truncate" title={product.asin || "--"}>{product.asin || "--"}</p>
                        {product.amazonSnapshotError ? <p className="text-[10px] text-amber-800" title={product.amazonSnapshotError}>Amazon 快照暂不可读</p> : product.amazonSnapshots ? <a href="/operations?tab=catalog" className="block truncate text-[10px] text-brand" title={product.amazonSnapshots.map((row) => `${row.sellerAccountId}/${row.marketplaceId}: ${row.listingStatus ?? "刊登未同步"} · 可售 ${row.available ?? "未知"} · ${row.freshness} · 库存更新 ${row.inventoryUpdatedAt ?? "未同步"} · ${row.lastError ?? ""}`).join("\n")}>{product.amazonSnapshots.length ? `Amazon ${product.amazonSnapshots.length} 店铺/站点 · 可售 ${product.amazonSnapshots.some((row) => row.available === null) ? "资料不全" : product.amazonSnapshots.reduce((sum, row) => sum + (row.available ?? 0), 0)}` : "Amazon 未同步"}</a> : null}
                      </td>
                      <td className="px-3 font-semibold metric-tabular">{product.purchasePrice.toFixed(2)}</td>
                      <td className="px-3">
                        <Badge tone={productStatusTones[product.status]}>{productStatusLabels[product.status]}</Badge>
                        {overdue ? <p className="mt-1 text-xs font-semibold text-danger">已超时</p> : null}
                      </td>
                      <td className="px-3">
                        <p className="truncate" title={getCurrentWorkflowAssignee(product) || "--"}>{formatAssigneePreview(getCurrentWorkflowAssignee(product)) || "--"}</p>
                      </td>
                      <td className="px-3">
                        <p className="truncate" title={formatAssigneeList(normalizeAssigneeList(product.opsAssignee, product.opsAssignees)) || "--"}>{formatAssigneeList(normalizeAssigneeList(product.opsAssignee, product.opsAssignees)) || "--"}</p>
                      </td>
                      <td className="px-3">
                        <p className="truncate" title={formatAssigneeList(normalizeAssigneeList(product.designerAssignee, product.designerAssignees)) || "--"}>{formatAssigneeList(normalizeAssigneeList(product.designerAssignee, product.designerAssignees)) || "--"}</p>
                      </td>
                      <td className="px-3">
                        <p className="truncate" title={product.supplierName || "--"}>{product.supplierName || "--"}</p>
                      </td>
                      <td className="px-3">
                        <p className="truncate text-xs" title={product.specs || "--"}>{product.specs || "--"}</p>
                      </td>
                      <td className="px-3">
                        {(() => {
                          const createdAt = formatProductCreatedAtDisplay(product.createdAt);
                          if (typeof createdAt === "string") {
                            return <p className="text-[11px] leading-tight text-foreground">--</p>;
                          }

                          return (
                            <p className="text-[11px] leading-tight tabular-nums text-foreground" title={product.createdAt}>
                              <span className="block">{createdAt.dateText}</span>
                              <span className="block">{createdAt.timeText}</span>
                            </p>
                          );
                        })()}
                      </td>
                      <td className="px-3">
                        <p className="truncate text-xs" title={product.keywords || "--"}>{product.keywords || "--"}</p>
                      </td>
                      <td className="px-3">
                        <p className="truncate text-xs" title={product.note || "--"}>{product.note || "--"}</p>
                      </td>
                      <td className="px-3 text-right">
                        <Button size="icon" variant="ghost" title="版本历史" onClick={() => onOpenHistory(product)}>
                          <History className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
                {virtualRows.afterHeight > 0 ? (
                  <tr aria-hidden="true">
                    <td colSpan={15} style={{ height: `${virtualRows.afterHeight}px`, padding: 0, border: 0 }} />
                  </tr>
                ) : null}
              </>
            ) : null}
            {!products.length && loading ? (
              <tr>
                <td colSpan={15} className="px-3 py-14 text-center text-sm text-muted">
                  正在从数据库读取商品数据...
                </td>
              </tr>
            ) : null}
            {!products.length && !loading ? (
              <tr>
                <td colSpan={15} className="px-3 py-14 text-center text-sm text-muted">
                  没有匹配的商品，调整筛选条件后再试。
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ActivityLogModal({
  entries,
  onClose,
}: {
  entries: string[];
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-foreground/40 p-6 backdrop-blur-sm">
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h3 className="text-lg font-bold text-foreground">处理记录</h3>
            <p className="mt-1 text-xs font-semibold text-muted">查看最近的商品处理和系统操作。</p>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            <X className="h-4 w-4" />
            关闭
          </Button>
        </div>
        <div className="thin-scrollbar flex-1 space-y-3 overflow-y-auto p-5">
          {entries.map((entry, index) => (
            <div key={`${entry}-${index}`} className="rounded-md border border-border bg-surface-muted px-3 py-2 text-sm font-medium text-foreground">
              {entry}
            </div>
          ))}
          {!entries.length ? <div className="rounded-md border border-border bg-surface-muted px-3 py-8 text-center text-sm text-muted">暂无处理记录</div> : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
          <Button size="sm" onClick={onClose}>
            确定
          </Button>
        </div>
      </div>
    </div>
  );
}
