import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { Copy, FileText, ImagePlus, Minus, Plus, Save, X } from "lucide-react";
import { useResizableColumns } from "@/lib/hooks/use-resizable-columns";
import { Button } from "@/components/ui/button";
import { useProductAttachmentActivity } from "./product-attachment-activity";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getProductAssetDownloadUrl,
  isPlaceholderProductImageAssetId,
  uploadProductAttachmentAsset,
  uploadProductImageAsset,
} from "@/lib/products/image-assets";
import { getProductImageUrls, useProductImageUrls } from "@/lib/products/signed-image-urls";
import type { ProductImageAsset } from "@/lib/products/types";
import {
  competitorTextFields,
  competitorTypeOptions,
  createDefaultPeakSeasonWeights,
  extraWideSupplierFields,
  improvementColumns,
  mediumSupplierFields,
  negativeCompetitorFields,
  peakSeasonMonths,
  peakSeasonWeightLevels,
  supplierFields,
  wideSupplierFields,
  type TrialCompetitorRow,
  type TrialImprovement,
  type TrialImprovementCellKey,
  type TrialImprovementRow,
  type TrialKeywordRow,
  type TrialPriceRow,
  type TrialProductDraft,
  type TrialSupplierRow,
} from "./product-workbench-model";
import {
  AmazonLinkButton,
  AmazonSearchLinkButton,
  DecimalInput,
  ExternalLinkButton,
  LabeledInput,
  ReadonlyMetric,
  SmallInput,
  SmallTextarea,
} from "./product-workbench-fields";
import { calculateExcelPricing } from "./product-workbench-utils";
import { ProductImageUploadProgressCard, type ProductImageUploadProgress } from "./product-editor-image-panel";

// Default column widths mirror the current auto-layout so the first render is
// visually unchanged; users can then resize per browser and the widths persist
// in localStorage only (never written to the server).
const DETAIL_TABLE_WIDTHS = {
  competitor: [146, 60, 76, 110, 110, 110, 110, 110, 110, 76, 40, 120, 120, 120, 120, 120, 136, 166],
  supplier: [245, 197, 197, 197, 67, 67, 67, 67, 167, 77, 77, 197, 197],
  keyword: [168, 168, 168, 168, 48],
};

// Default width per pricing header; the visible columns depend on the
// "show optional metrics" toggle, so widths are derived from the visible set.
const PRICING_HEADER_WIDTHS: Record<string, number> = {
  "品名": 236,
  "长\ncm": 76,
  "宽\ncm": 76,
  "高\ncm": 76,
  "实际重\nKg": 76,
  "材积重\nKg": 64,
  "建议售价\n(USD)": 76,
  "采购成本\n（RMB）": 76,
  "FBA配送费\n(USD)": 76,
  "3.5%燃油$": 76,
  "海运单价\n（RMB）": 67,
  "海运头程\n（RMB）": 76,
  "佣金(USD)": 76,
  "月仓储费(USD)": 76,
  "汇率": 50,
  "保本价(USD)": 76,
  "海运毛利润\n(USD)": 53,
  "海运毛利润率": 76,
  "体积重量/磅": 76,
  "重量/磅": 76,
};

function isPdfDataUrl(value: string) {
  return value.startsWith("data:application/pdf");
}

function PricingNameInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const resize = (element: HTMLTextAreaElement) => {
    element.style.height = "32px";
    element.style.height = `${Math.max(32, Math.min(element.scrollHeight, 60))}px`;
  };

  useEffect(() => {
    if (inputRef.current) {
      resize(inputRef.current);
    }
  }, [value]);

  return (
    <textarea
      ref={inputRef}
      rows={1}
      style={{ height: 32 }}
      className="max-h-[60px] w-[220px] resize-none overflow-y-auto rounded-md border border-border bg-white px-2 py-1 text-xs leading-5 text-foreground outline-none focus:border-brand"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onInput={(event) => resize(event.currentTarget)}
    />
  );
}

function LivePriceInput({ value, onChange, placeholder }: { value: number; onChange: (value: number) => void; placeholder?: string }) {
  const [text, setText] = useState(value ? String(value) : "");
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(value ? String(value) : ""); }, [value]);
  return <input type="text" inputMode="decimal" placeholder={placeholder} value={text}
    className="h-8 w-[60px] min-w-[60px] rounded-md border border-border bg-white px-2 text-xs text-foreground outline-none focus:border-brand"
    onFocus={() => { focused.current = true; }}
    onChange={(event) => { const next = event.target.value; setText(next); const n = next.trim() ? Number(next) : 0; if (Number.isFinite(n)) onChange(n); }}
    onBlur={() => { focused.current = false; const n = text.trim() ? Number(text) : 0; if (!Number.isFinite(n)) setText(value ? String(value) : ""); }} />;
}

export function ProductWorkbookDetailSections({
  detail,
  onPricingChange,
  onPricingCopy,
  onPricingAdd,
  onPricingRemove,
  onCompetitorChange,
  onCompetitorAdd,
  onCompetitorRemove,
  onSupplierChange,
  onSupplierAdd,
  onSupplierRemove,
  onImprovementChange,
  onPeakSeasonWeightsChange,
  onImprovementRowChange,
  onKeywordChange,
  onKeywordsReplace,
  onRemarkChange,
  onRemarkImagesChange,
}: {
  detail: TrialProductDraft;
  onPricingChange: (index: number, field: keyof TrialPriceRow, value: string | number) => void;
  onPricingCopy: (index: number) => void;
  onPricingAdd: () => void;
  onPricingRemove: () => void;
  onCompetitorChange: (index: number, field: keyof TrialCompetitorRow, value: string, asset?: ProductImageAsset) => void;
  onCompetitorAdd: () => void;
  onCompetitorRemove: () => void;
  onSupplierChange: (index: number, field: keyof TrialSupplierRow, value: string | number) => void;
  onSupplierAdd: () => void;
  onSupplierRemove: () => void;
  onImprovementChange: (field: Exclude<keyof TrialImprovement, "rows" | "peakSeasonWeights">, value: string) => void;
  onPeakSeasonWeightsChange: (value: number[]) => void;
  onImprovementRowChange: (index: number, field: TrialImprovementCellKey, value: string) => void;
  onKeywordChange: (index: number, field: keyof TrialKeywordRow, value: string | number) => void;
  onKeywordsReplace: (keywords: TrialKeywordRow[]) => void;
  onRemarkChange: (value: string) => void;
  onRemarkImagesChange: (images: string[], imageAssets?: ProductImageAsset[]) => void;
}) {
  const [showOptionalPricingMetrics, setShowOptionalPricingMetrics] = useState(false);
  const [lengthUnit, setLengthUnit] = useState<"cm" | "in">("cm");
  const [weightUnit, setWeightUnit] = useState<"kg" | "lb">("kg");

  const competitorCols = useResizableColumns("amazon_bulk_ad_detail_competitor_widths", DETAIL_TABLE_WIDTHS.competitor);
  const supplierCols = useResizableColumns("amazon_bulk_ad_detail_supplier_widths", DETAIL_TABLE_WIDTHS.supplier);
  const keywordCols = useResizableColumns("amazon_bulk_ad_detail_keyword_widths", DETAIL_TABLE_WIDTHS.keyword);

  const displayValue = (value: number, factor: number) => Number((value / factor).toFixed(4));
  const optionalPricingMetricLabels = new Set([
    "3.5%燃油$",
    "佣金(USD)",
    "月仓储费(USD)",
    "保本价(USD)",
    "体积重量/磅",
    "重量/磅",
  ]);
  const pricingHeaders = [
    "品名",
    "长\ncm",
    "宽\ncm",
    "高\ncm",
    "实际重\nKg",
    "材积重\nKg",
    "建议售价\n(USD)",
    "采购成本\n（RMB）",
    "FBA配送费\n(USD)",
    "3.5%燃油$",
    "海运单价\n（RMB）",
    "海运头程\n（RMB）",
    "佣金(USD)",
    "月仓储费(USD)",
    "汇率",
    "保本价(USD)",
    "海运毛利润\n(USD)",
    "海运毛利润率",
    "体积重量/磅",
    "重量/磅",
  ];
  const visiblePricingHeaders = pricingHeaders.filter(
    (label) => showOptionalPricingMetrics || !optionalPricingMetricLabels.has(label),
  );
  const pricingDefaults = [...visiblePricingHeaders.map((label) => PRICING_HEADER_WIDTHS[label] ?? 76), 40];
  const pricingCols = useResizableColumns("amazon_bulk_ad_detail_pricing_widths", pricingDefaults);

  return (
    <div className="space-y-4 [&_textarea]:resize-none">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>区域 1：利润试算</CardTitle>
          <div className="flex gap-2">
            <Link href="/operations/calculators" className="inline-flex items-center rounded-md border border-border bg-white px-3 text-xs font-semibold">FBA费用测算</Link>
            <Button variant="secondary" size="icon" title="增加试算行" onClick={onPricingAdd}>
              <Plus className="h-4 w-4" />
            </Button>
            <Button variant="secondary" size="icon" title="删除最后一行" disabled={detail.pricingRows.length <= 1} onClick={onPricingRemove}>
              <Minus className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="thin-scrollbar overflow-auto">
          <table className="table-fixed text-left text-xs" style={{ width: pricingCols.tableWidth }}>
            <colgroup>
              {pricingCols.widths.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead className="bg-surface-muted text-muted">
              <tr>
                {visiblePricingHeaders.map((label, index) => (
                  <th
                    key={label}
                    className={`relative px-2 py-2 font-bold ${["建议售价\n(USD)", "采购成本\n（RMB）", "海运毛利润率"].includes(label) ? "text-danger" : ""}`}
                  >
                    {["长\ncm", "宽\ncm", "高\ncm", "实际重\nKg", "材积重\nKg"].includes(label) ? <><span className="block">{label.split("\n")[0]}</span><span className="inline-flex rounded border border-border bg-white p-0.5">{(label.endsWith("cm") ? ["cm", "in"] : ["kg", "lb"]).map((unit) => <button type="button" key={unit} aria-label={`${label.split("\n")[0]} ${unit}`} aria-pressed={label.endsWith("cm") ? lengthUnit === unit : weightUnit === unit} className={`rounded px-1 py-0.5 ${(label.endsWith("cm") ? lengthUnit === unit : weightUnit === unit) ? "bg-surface-muted text-foreground" : "text-muted"}`} onClick={() => label.endsWith("cm") ? setLengthUnit(unit as "cm" | "in") : setWeightUnit(unit as "kg" | "lb")}>{unit}</button>)}</span></> : label.includes("\n") ? label.split("\n").map((part, partIndex) => <span key={partIndex} className="block">{part}</span>) : label}
                    {index < visiblePricingHeaders.length - 1 ? <div {...pricingCols.getResizerProps(index, label)} /> : null}
                  </th>
                ))}
                <th className="w-10 min-w-10 px-1 py-2 text-center">
                  <button
                    type="button"
                    className="rounded p-1 text-foreground hover:bg-surface"
                    title={showOptionalPricingMetrics ? "隐藏计算列" : "显示隐藏的计算列"}
                    aria-label={showOptionalPricingMetrics ? "隐藏计算列" : "显示隐藏的计算列"}
                    onClick={() => setShowOptionalPricingMetrics((current) => !current)}
                  >
                    {showOptionalPricingMetrics ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {detail.pricingRows.map((row, index) => {
                const calc = calculateExcelPricing(row);

                return (
                  <tr key={index} className="border-t border-border align-top">
                    <td className="px-2 py-2">
                      <PricingNameInput
                        value={row.name}
                        onChange={(value) => onPricingChange(index, "name", value)}
                      />
                    </td>
                    {(["lengthCm", "widthCm", "heightCm"] as const).map((field) => { const factor = lengthUnit === "cm" ? 1 : 2.54; return <td key={field} className="px-2 py-2"><LivePriceInput value={displayValue(row[field], factor)} onChange={(value) => onPricingChange(index, field, value * factor)} /></td>; })}
                    <td className="px-2 py-2"><LivePriceInput value={displayValue(row.actualWeightKg, weightUnit === "kg" ? 1 : 0.45359237)} onChange={(value) => onPricingChange(index, "actualWeightKg", value * (weightUnit === "kg" ? 1 : 0.45359237))} /></td>
                    <ReadonlyMetric value={Number((calc.volumeWeightKg / (weightUnit === "kg" ? 1 : 0.45359237)).toPrecision(4)).toString()} />
                    <td className="px-2 py-2"><LivePriceInput value={row.suggestedPrice} onChange={(value) => onPricingChange(index, "suggestedPrice", value)} /></td>
                    <td className="px-2 py-2"><DecimalInput compact value={row.purchaseCost} onChange={(value) => onPricingChange(index, "purchaseCost", value)} /></td>
                    <td className="px-2 py-2"><LivePriceInput value={row.fbaFee} placeholder={calc.automaticFbaFee?.toFixed(2)} onChange={(value) => onPricingChange(index, "fbaFee", value)} /></td>
                    {showOptionalPricingMetrics && <td className="px-2 py-2 font-semibold text-muted metric-tabular">{calc.fuelFee.toFixed(2)}</td>}
                    <td className="px-2 py-2"><DecimalInput compact value={row.oceanFreightUnitPrice} onChange={(value) => onPricingChange(index, "oceanFreightUnitPrice", value)} /></td>
                    <ReadonlyMetric value={calc.oceanFreight} />
                    {showOptionalPricingMetrics && <ReadonlyMetric value={calc.commission} />}
                    {showOptionalPricingMetrics && <ReadonlyMetric value={calc.monthlyStorageFee} />}
                    <td className="px-2 py-2"><DecimalInput compact value={row.exchangeRate} onChange={(value) => onPricingChange(index, "exchangeRate", value)} /></td>
                    {showOptionalPricingMetrics && <ReadonlyMetric value={calc.breakEvenPrice} />}
                    <ReadonlyMetric value={calc.profit} />
                    <ReadonlyMetric value={`${(calc.profitRate * 100).toFixed(1)}%`} />
                    {showOptionalPricingMetrics && <ReadonlyMetric value={calc.volumeWeightLb} />}
                    {showOptionalPricingMetrics && <ReadonlyMetric value={calc.actualWeightLb} />}
                    <td className="w-10 min-w-10 px-1 py-2 text-center">
                      <button
                        type="button"
                        className="rounded p-1 text-muted hover:bg-surface hover:text-foreground"
                        title="复制当前行并新增"
                        aria-label={`复制第 ${index + 1} 行并新增`}
                        onClick={() => onPricingCopy(index)}
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card className="h-fit self-start">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>区域 2：竞品分析</CardTitle>
          <div className="flex gap-2">
            <Button variant="secondary" size="icon" title="增加竞品行" onClick={onCompetitorAdd}>
              <Plus className="h-4 w-4" />
            </Button>
            <Button variant="secondary" size="icon" title="删除最后一个竞品" disabled={detail.competitors.length <= 1} onClick={onCompetitorRemove}>
              <Minus className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="thin-scrollbar h-fit overflow-x-auto overflow-y-hidden">
          <table className="table-fixed border-collapse text-left text-xs [&_th]:border [&_th]:border-border [&_td]:border [&_td]:border-border" style={{ width: competitorCols.tableWidth }}>
            <colgroup>
              {competitorCols.widths.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead className="bg-surface-muted text-muted">
              <tr>
                {["热销变体图片", "ASIN", "近30天销量", "变体数量", "变体类型", "热销变体规格", "热销变体价格($)", "FBA费用($)", "近3个月价格变动备注", "评论数", "评分", "差评点1", "差评点2", "差评点3", "差评点4", "差评点5", "竞品包装尺寸", "备注"].map((label, index, labels) => (
                  <th key={label} className="relative break-words px-1 py-2 font-bold">
                    {label}
                    {index < labels.length - 1 ? <div {...competitorCols.getResizerProps(index, label)} /> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {detail.competitors.map((row, index) => (
                <tr key={index} className="border-t border-border align-top">
                  <td className="px-2 py-1">
                    <div className="w-[130px] space-y-2">
                      <ImageUploadSquare
                        image={row.hotVariantImage}
                        asset={row.hotVariantImageAsset}
                        previewImage={row.hotVariantImageAsset?.previewUrl || row.hotVariantImageAsset?.originalUrl || row.hotVariantImage}
                        onChange={(value) => onCompetitorChange(index, "hotVariantImage", value)}
                        onAssetChange={(asset) => onCompetitorChange(index, "hotVariantImage", asset.thumbUrl || asset.originalUrl, asset)}
                      />
                      <select
                        className="h-8 w-[130px] rounded-md border border-border bg-white px-2 text-xs font-semibold text-foreground outline-none focus:border-brand"
                        value={row.type}
                        onChange={(event) => onCompetitorChange(index, "type", event.target.value)}
                      >
                        {competitorTypeOptions.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td className="px-1 py-1">
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        className="block h-[105px] w-full min-w-0 resize-none rounded-md border border-border bg-white px-1 py-1 text-xs leading-4 text-foreground outline-none focus:border-brand"
                        value={row.asin}
                        onChange={(event) => onCompetitorChange(index, "asin", event.target.value)}
                      />
                      <AmazonLinkButton asin={row.asin} />
                    </div>
                  </td>
                  {competitorTextFields.map((field) => (
                    <td key={field} className="px-1 py-1">
                      {negativeCompetitorFields.has(field) ? (
                        <NegativePointEditor
                          value={String(row[field] ?? "")}
                          disabled={row.type !== "直接竞品"}
                          onChange={(value) => onCompetitorChange(index, field, value)}
                        />
                      ) : (
                        <textarea
                          rows={2}
                          className="block h-[180px] w-full min-w-0 resize-none rounded-md border border-border bg-white px-1 py-1 text-xs leading-4 text-foreground outline-none focus:border-brand"
                          value={String(row[field] ?? "")}
                          onChange={(event) => onCompetitorChange(index, field, event.target.value)}
                        />
                      )}
                    </td>
                  ))}
                  <td className="px-2 py-1">
                    <div className="w-[150px]">
                      <textarea
                        rows={2}
                        className="block h-[50px] w-full min-w-0 resize-none rounded-md border border-border bg-white px-1 py-1 text-xs leading-4 text-foreground outline-none focus:border-brand"
                        value={row.note}
                        onChange={(event) => onCompetitorChange(index, "note", event.target.value)}
                      />
                      <ImageUploadSquare
                        image={row.noteImage}
                        asset={row.noteImageAsset}
                        previewImage={row.noteImageAsset?.previewUrl || row.noteImageAsset?.originalUrl || row.noteImage}
                        onChange={(value) => onCompetitorChange(index, "noteImage", value)}
                        onAssetChange={(asset) => onCompetitorChange(index, "noteImage", asset.thumbUrl || asset.originalUrl, asset)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>区域 3：供应商报价</CardTitle>
          <div className="flex gap-2">
            <Button variant="secondary" size="icon" title="增加供应商" onClick={onSupplierAdd}>
              <Plus className="h-4 w-4" />
            </Button>
            <Button variant="secondary" size="icon" title="删除最后一个供应商" disabled={detail.suppliers.length <= 1} onClick={onSupplierRemove}>
              <Minus className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="thin-scrollbar overflow-auto">
          <table className="table-fixed border-collapse text-left text-xs [&_th]:border [&_th]:border-border [&_td]:border [&_td]:border-border" style={{ width: supplierCols.tableWidth }}>
            <colgroup>
              {supplierCols.widths.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead className="bg-surface-muted text-muted">
              <tr>
                {["供应商产品链接", "厂家名称", "配置", "起订量", "交期", "国内物流费", "相关认证", "专利国家", "产品包装方式", "报价（20套）", "报价（100-500套）", "开票信息", "备注"].map((label, index, labels) => (
                  <th key={label} className="relative px-2 py-2 font-bold">
                    {label}
                    {index < labels.length - 1 ? <div {...supplierCols.getResizerProps(index, label)} /> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {detail.suppliers.map((row, index) => (
                <tr key={index} className="border-t border-border align-top">
                  {supplierFields.map((field) => (
                    <td key={field} className="px-2 py-2">
                      {field === "productUrl" ? (
                        <div className="flex gap-2">
                          <SmallTextarea size="supplierWide" value={row[field]} onChange={(value) => onSupplierChange(index, field, value)} />
                          <ExternalLinkButton href={row[field]} />
                        </div>
                      ) : field === "cost100" || field === "cost300" ? (
                        <DecimalInput compact value={Number(row[field]) || 0} onChange={(value) => onSupplierChange(index, field, value)} />
                      ) : (
                        <SmallTextarea
                          size={getSupplierTextareaSize(field)}
                          value={row[field]}
                          onChange={(value) => onSupplierChange(index, field, value)}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>区域 4：产品改进点</CardTitle>
        </CardHeader>
        <CardContent className="thin-scrollbar overflow-auto">
          <ImprovementTable
            detail={detail}
            improvement={detail.improvement}
            onChange={onImprovementChange}
            onPeakSeasonWeightsChange={onPeakSeasonWeightsChange}
            onRowChange={onImprovementRowChange}
            onRemarkImagesChange={onRemarkImagesChange}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>区域 5：关键词</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,1fr)]">
            <div className="thin-scrollbar overflow-auto">
              <table className="table-fixed text-left text-xs" style={{ width: keywordCols.tableWidth }}>
              <colgroup>
                {keywordCols.widths.map((width, index) => (
                  <col key={index} style={{ width }} />
                ))}
              </colgroup>
              <thead className="bg-surface-muted text-muted">
                <tr>
                  {["关键词", "CPC", "月搜索量", "ABA周排名", "Amazon 搜索"].map((label, index, labels) => (
                    <th key={label} className={`relative px-2 py-2 ${index === labels.length - 1 ? "w-12" : ""}`}>
                      {index === labels.length - 1 ? <span className="sr-only">{label}</span> : label}
                      {index < labels.length - 1 ? <div {...keywordCols.getResizerProps(index, label)} /> : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.keywords.map((row, index) => (
                  <tr key={index} className="border-t border-border">
                    <td className="px-2 py-2"><SmallInput value={row.keyword} onChange={(value) => onKeywordChange(index, "keyword", value)} /></td>
                    <td className="px-2 py-2"><DecimalInput value={row.cpc} onChange={(value) => onKeywordChange(index, "cpc", value)} /></td>
                    <td className="px-2 py-2"><SmallInput type="number" value={row.monthlySearches} onChange={(value) => onKeywordChange(index, "monthlySearches", value)} /></td>
                    <td className="px-2 py-2"><SmallInput type="number" value={row.abaRank} onChange={(value) => onKeywordChange(index, "abaRank", value)} /></td>
                    <td className="px-2 py-2"><AmazonSearchLinkButton keyword={row.keyword} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <KeywordBulkInput onApply={onKeywordsReplace} />
          </div>
          <label className="block text-xs font-semibold text-muted">
            备注
            <textarea
              className="mt-1 min-h-24 w-full rounded-md border border-border px-3 py-2 text-sm text-foreground outline-none focus:border-brand"
              value={detail.remark}
              onChange={(event) => onRemarkChange(event.target.value)}
            />
          </label>
          <RemarkImagesUploader images={detail.remarkImages ?? []} imageAssets={detail.remarkImageAssets} onChange={onRemarkImagesChange} />
        </CardContent>
      </Card>
    </div>
  );
}

export function getSupplierTextareaSize(field: keyof TrialSupplierRow) {
  if (wideSupplierFields.has(field) || extraWideSupplierFields.has(field)) {
    return "supplierWide";
  }

  if (mediumSupplierFields.has(field)) {
    return "supplierMedium";
  }

  return "supplierCompact";
}

function ImageUploadSquare({
  image,
  asset,
  previewImage,
  onChange,
  onAssetChange,
  allowPdf = false,
}: {
  image: string;
  asset?: ProductImageAsset;
  previewImage?: string;
  onChange: (value: string) => void;
  onAssetChange?: (asset: ProductImageAsset) => void;
  allowPdf?: boolean;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewSource, setPreviewSource] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  useProductAttachmentActivity(isUploading);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const thumbFileId = asset && !isPlaceholderProductImageAssetId(asset.thumbFileId || asset.id)
    ? asset.thumbFileId || asset.id
    : undefined;
  const { urls: signedImageUrls, refresh: refreshSignedImageUrls } = useProductImageUrls([thumbFileId]);
  const [retriedSignedImage, setRetriedSignedImage] = useState(false);
  const imageSources = Array.from(new Set([
    thumbFileId ? signedImageUrls[thumbFileId] : undefined,
    ...(thumbFileId ? [] : [previewImage, image, asset?.thumbUrl, asset?.downloadUrl]),
  ].map((value) => value?.trim()).filter((value): value is string => Boolean(value))));
  const [failedImageSources, setFailedImageSources] = useState<string[]>([]);
  const displayedImageSource = imageSources.find((source) => !failedImageSources.includes(source)) ?? "";

  useEffect(() => {
    setFailedImageSources([]);
    setRetriedSignedImage(false);
  }, [image, previewImage, asset?.id, asset?.thumbUrl, asset?.downloadUrl]);

  async function handleFile(file: File | undefined) {
    if (!file) {
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setUploadError("");

    try {
      const asset = await uploadProductAttachmentAsset(file, { onUploadProgress: setUploadProgress });
      onChange(asset.thumbUrl || asset.originalUrl);
      onAssetChange?.(asset);
      setPreviewOpen(false);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "图片上传失败。");
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setIsUploading(false);
      setUploadProgress(0);
    }
  }

  async function openPreview() {
    const fileId = asset && !isPlaceholderProductImageAssetId(asset.previewFileId || asset.id)
      ? asset.previewFileId || asset.id
      : undefined;
    let source = "";
    if (fileId) {
      try {
        source = (await getProductImageUrls([fileId])).get(fileId) || "";
      } catch {
        // Legacy references continue through the compatibility route below.
      }
    }
    source ||= getProductAssetDownloadUrl(asset) || (image.startsWith("data:") ? "" : previewImage || image);
    if (!source) {
      return;
    }
    setPreviewSource(source);
    setPreviewLoading(true);
    setPreviewOpen(true);
  }

  const hasUploadedAsset = Boolean(asset?.id && !isPlaceholderProductImageAssetId(asset.id));
  const hasFile = Boolean(image || hasUploadedAsset);
  const isPdf = asset?.mimeType === "application/pdf" || isPdfDataUrl(image) || image.toLowerCase().endsWith(".pdf");

  return (
    <>
      {hasFile ? (
        <button
          type="button"
          className="flex h-[130px] w-[130px] items-center justify-center overflow-hidden rounded-md border border-border bg-surface-muted"
          onClick={() => void openPreview()}
          title="查看大图"
        >
          {isPdf ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-md bg-white text-center">
              <FileText className="h-10 w-10 text-brand" />
              <span className="max-w-[112px] truncate px-2 text-xs font-semibold text-foreground">{asset?.name || "PDF"}</span>
            </div>
          ) : (
            displayedImageSource ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={displayedImageSource}
                alt="竞品图片"
                className="h-full w-full object-contain p-1"
                onError={() => {
                  if (thumbFileId && !retriedSignedImage) {
                    setRetriedSignedImage(true);
                    void refreshSignedImageUrls([thumbFileId]).catch(() => undefined);
                  } else {
                    setFailedImageSources((current) => current.includes(displayedImageSource)
                      ? current
                      : [...current, displayedImageSource]);
                  }
                }}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-muted">图片加载失败</div>
            )
          )}
        </button>
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            className="flex h-[130px] w-[130px] items-center justify-center rounded-md border border-dashed border-border bg-surface-muted text-center text-xs font-semibold text-muted transition-colors hover:border-brand hover:bg-white"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {isUploading ? "上传中" : "上传图片"}
          </button>
          {isUploading ? <UploadProgressBar progress={uploadProgress} /> : null}
        </div>
      )}
      {uploadError ? <p className="text-[11px] font-semibold text-danger">{uploadError}</p> : null}
      <input ref={fileInputRef} type="file" accept={allowPdf ? "image/*,.pdf" : "image/*"} className="hidden" onChange={(event) => void handleFile(event.target.files?.[0])} />

      {previewOpen && (image || asset?.id) ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/70 p-6" onClick={() => setPreviewOpen(false)} role="dialog" aria-modal="true">
          <div className="relative flex max-h-full max-w-5xl items-center justify-center" onClick={(event) => event.stopPropagation()}>
            <div className="absolute right-0 top-0 z-10 flex translate-y-[-120%] gap-2">
              <Button variant="secondary" size="sm" disabled={isUploading} onClick={(event) => { event.stopPropagation(); fileInputRef.current?.click(); }}>
                <ImagePlus className="h-4 w-4" />
                {isUploading ? "上传中" : allowPdf ? "替换文件" : "替换图片"}
              </Button>
              <Button variant="secondary" size="sm" onClick={(event) => { event.stopPropagation(); setPreviewOpen(false); }}>
                <X className="h-4 w-4" />
                关闭
              </Button>
            </div>
            <div className="flex items-center justify-center" onClick={() => setPreviewOpen(false)}>
              {isPdf ? (
                <>
                  {previewLoading ? <p className="absolute text-sm font-semibold text-white">正在下载</p> : null}
                  <object data={previewSource} type="application/pdf" className={`h-[82vh] w-[88vw] rounded-lg bg-white shadow-2xl ${previewLoading ? "opacity-0" : ""}`} onLoad={() => setPreviewLoading(false)} onClick={(event) => event.stopPropagation()}>
                    <p className="rounded-lg bg-white px-4 py-3 text-sm text-muted">PDF 预览不可用。</p>
                  </object>
                </>
              ) : (
                <>
                  {previewLoading ? <p className="absolute text-sm font-semibold text-white">正在下载</p> : null}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previewSource} alt="竞品大图" className={`max-h-[82vh] max-w-[88vw] rounded-lg bg-white object-contain shadow-2xl ${previewLoading ? "opacity-0" : ""}`} onLoad={() => setPreviewLoading(false)} onError={() => setPreviewLoading(false)} onClick={(event) => event.stopPropagation()} />
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function RemarkImagesUploader({
  images,
  imageAssets,
  onChange,
}: {
  images: string[];
  imageAssets?: ProductImageAsset[];
  onChange: (images: string[], imageAssets?: ProductImageAsset[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  useProductAttachmentActivity(isUploading);
  const [uploadError, setUploadError] = useState("");
  const [uploadingFiles, setUploadingFiles] = useState<ProductImageUploadProgress[]>([]);

  async function handleFiles(files: FileList | null) {
    const selected = Array.from(files ?? []);
    if (!selected.length) {
      return;
    }

    setIsUploading(true);
    const uploads = selected.map((file, index) => ({
      id: `remark-image-upload-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      file,
    }));
    setUploadingFiles(uploads.map(({ id, file }) => ({ id, name: file.name, progress: 0 })));
    setUploadError("");

    try {
      const results = await Promise.allSettled(
        uploads.map(({ id, file }) =>
          uploadProductAttachmentAsset(file, {
            onUploadProgress: (progress) => {
              setUploadingFiles((current) => current.map((item) => (item.id === id ? { ...item, progress } : item)));
            },
          }),
        ),
      );
      const nextAssets = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      const firstError = results.find((result) => result.status === "rejected");

      if (nextAssets.length) {
        onChange(
          [...images, ...nextAssets.map((asset) => asset.thumbUrl || asset.originalUrl)],
          [...(imageAssets ?? []), ...nextAssets],
        );
      }

      if (firstError && firstError.status === "rejected") {
        setUploadError(firstError.reason instanceof Error ? firstError.reason.message : "图片上传失败。");
      }
    } finally {
      setIsUploading(false);
      setUploadingFiles([]);
    }
  }

  return (
    <div className="rounded-md border border-border bg-surface-muted p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-bold text-muted">备注图片</p>
        <Button variant="secondary" size="sm" disabled={isUploading} onClick={() => inputRef.current?.click()}>
          {isUploading ? <Save className="h-4 w-4 animate-pulse" /> : <ImagePlus className="h-4 w-4" />}
          {isUploading ? "上传中" : "批量上传图片 / PDF"}
        </Button>
      </div>
      {uploadError ? <p className="mt-2 text-xs font-semibold text-danger">{uploadError}</p> : null}
      {uploadingFiles.length ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {uploadingFiles.map((upload) => (
            <ProductImageUploadProgressCard key={upload.id} upload={upload} />
          ))}
        </div>
      ) : null}
      <input
        ref={inputRef}
        className="hidden"
        type="file"
        accept="image/*,.pdf"
        multiple
        onChange={(event) => {
          void handleFiles(event.target.files);
          event.currentTarget.value = "";
        }}
      />
      {images.length ? (
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          {images.map((image, index) => (
            <div key={`${image.slice(0, 32)}-${index}`} className="space-y-2">
              <ImageUploadSquare
                image={imageAssets?.[index]?.thumbUrl || image}
                asset={imageAssets?.[index]}
                previewImage={imageAssets?.[index]?.previewUrl || imageAssets?.[index]?.originalUrl || imageAssets?.[index]?.thumbUrl || image}
                allowPdf
                onChange={(value) =>
                  onChange(
                    images.map((item, itemIndex) => (itemIndex === index ? value : item)),
                    imageAssets,
                  )
                }
                onAssetChange={(asset) =>
                  onChange(
                    images,
                    imageAssets?.map((currentAsset, assetIndex) => (assetIndex === index ? asset : currentAsset)),
                  )
                }
              />
              <Button variant="secondary" size="sm" className="w-[130px]" onClick={() => onChange(images.filter((_, itemIndex) => itemIndex !== index), imageAssets?.filter((_, itemIndex) => itemIndex !== index))}>
                删除
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-3 rounded-md border border-dashed border-border bg-white px-3 py-6 text-center text-xs font-semibold text-muted">
          导入 Excel 中非热销变体图片，或手动批量上传图片 / PDF 后会显示在这里。
        </div>
      )}
    </div>
  );
}

function UploadProgressBar({ progress }: { progress: number }) {
  const percentage = Math.round(Math.max(0, Math.min(1, progress)) * 100);

  return (
    <div className="w-[130px]">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-border"
        role="progressbar"
        aria-label="文件上传进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percentage}
      >
        <div className="h-full rounded-full bg-brand transition-[width] duration-150" style={{ width: `${percentage}%` }} />
      </div>
      <p className="mt-1 text-center text-[10px] font-semibold tabular-nums text-muted">{percentage}%</p>
    </div>
  );
}

function NegativePointEditor({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const parsed = parseNegativePointValue(value);
  const [draft, setDraft] = useState(parsed);

  useEffect(() => {
    if (!open) {
      setDraft(parseNegativePointValue(value));
    }
  }, [open, value]);

  function updateSummary(summary: string) {
    onChange(buildNegativePointValue({ ...parsed, summary }));
  }

  function updateCount(count: string) {
    onChange(buildNegativePointValue({ ...parsed, count }));
  }

  function updateDraftCount(count: string) {
    setDraft((current) => ({
      ...current,
      count,
      originals: normalizeOriginalsLength(current.originals, parseOriginalCount(count)),
    }));
  }

  function saveOriginals() {
    onChange(buildNegativePointValue({
      ...draft,
      count: String(draft.originals.filter((original) => original.trim()).length),
    }));
    setOpen(false);
  }

  const originalCount = parseOriginalCount(parsed.count);
  const draftOriginals = normalizeOriginalsLength(draft.originals, parseOriginalCount(draft.count));
  if (draftOriginals.at(-1)?.trim()) {
    draftOriginals.push("");
  }

  return (
    <>
      <div className={`h-[180px] w-full min-w-0 rounded-md border border-border p-1 ${disabled ? "bg-surface-muted" : "bg-white"}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_42px] gap-1">
          <input
            className="h-8 min-w-0 rounded border border-border px-1 text-xs outline-none focus:border-brand disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-muted"
            value={parsed.summary}
            disabled={disabled}
            placeholder="差评总结"
            onChange={(event) => updateSummary(event.target.value)}
          />
          <input
            className="h-8 rounded border border-border px-1 text-xs outline-none focus:border-brand disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-muted"
            value={parsed.count}
            disabled={disabled}
            placeholder="数"
            onChange={(event) => updateCount(event.target.value)}
          />
        </div>
        <button
          type="button"
          className="mt-1 h-[134px] w-full overflow-hidden rounded border border-border bg-white px-2 py-2 text-left text-xs text-foreground disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-muted"
          disabled={disabled}
          onClick={() => {
            setDraft(parsed);
            setOpen(true);
          }}
        >
          {parsed.originals.filter(Boolean).length ? (
            <span className="whitespace-pre-line">{parsed.originals.filter(Boolean).join("\n")}</span>
          ) : (
            <span className="text-muted">点击填写{originalCount}条差评原文</span>
          )}
        </button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/55 p-6">
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-lg bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h3 className="text-lg font-bold text-foreground">差评原文</h3>
                <p className="mt-1 text-xs font-semibold text-muted">已填写 {draft.originals.filter((original) => original.trim()).length} 条原文，填写后自动追加下一行，数量按非空原文自动统计。</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
                <X className="h-4 w-4" />
                关闭
              </Button>
            </div>
            <div className="thin-scrollbar max-h-[560px] space-y-3 overflow-y-auto p-5">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_120px]">
                <LabeledInput label="差评总结" value={draft.summary} onChange={(summary) => setDraft((current) => ({ ...current, summary }))} />
                <LabeledInput label="数量" value={draft.count} onChange={updateDraftCount} />
              </div>
              {draftOriginals.map((original, index) => (
                <label key={index} className="block text-xs font-semibold text-muted">
                  差评原文 {index + 1}
                  <textarea
                    className="mt-1 min-h-20 w-full rounded-md border border-border px-3 py-2 text-sm text-foreground outline-none focus:border-brand"
                    value={original}
                    onChange={(event) => {
                      const value = event.target.value;
                      setDraft((current) => {
                        const originals = normalizeOriginalsLength(current.originals, index + 1);
                        originals[index] = value;
                        return {
                          ...current,
                          originals,
                          count: String(originals.filter((original) => original.trim()).length),
                        };
                      });
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-5 py-4">
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
                取消
              </Button>
              <Button size="sm" onClick={saveOriginals}>
                <Save className="h-4 w-4" />
                保存
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function createEmptyImprovementRow(): TrialImprovementRow {
  return {
    material: "",
    size: "",
    functionImprovement: "",
    appearance: "",
    accessories: "",
    packaging: "",
    manual: "",
    imageCopySuggestion: "",
    certification: "",
  };
}

export function getImprovementRow(improvement: TrialImprovement, index: number): TrialImprovementRow {
  if (improvement.rows?.[index]) {
    return { ...createEmptyImprovementRow(), ...improvement.rows[index] };
  }

  if (index === 0) {
    return {
      material: improvement.material,
      size: improvement.size,
      functionImprovement: improvement.functionImprovement,
      appearance: improvement.appearance,
      accessories: improvement.accessories,
      packaging: improvement.packaging,
      manual: improvement.manual,
      imageCopySuggestion: improvement.imageCopySuggestion,
      certification: improvement.certification,
    };
  }

  return createEmptyImprovementRow();
}

function ImprovementTable({
  detail,
  improvement,
  onChange,
  onPeakSeasonWeightsChange,
  onRowChange,
  onRemarkImagesChange,
}: {
  detail: TrialProductDraft;
  improvement: TrialImprovement;
  onChange: (field: Exclude<keyof TrialImprovement, "rows" | "peakSeasonWeights">, value: string) => void;
  onPeakSeasonWeightsChange: (value: number[]) => void;
  onRowChange: (index: number, field: TrialImprovementCellKey, value: string) => void;
  onRemarkImagesChange: (images: string[], imageAssets?: ProductImageAsset[]) => void;
}) {
  const painRows = buildImprovementPainRows(detail);
  const visiblePainRows = painRows.length ? painRows : [{ summary: "", count: "" }];
  const improvementColumnWidths = improvementColumns.map((column) => getImprovementColumnWidth(improvement, visiblePainRows.length, column.field));
  const tableWidth = 412 + improvementColumnWidths.reduce((total, width) => total + width, 0);
  const remarkUploadRef = useRef<HTMLInputElement | null>(null);
  const [remarkUploading, setRemarkUploading] = useState(false);
  useProductAttachmentActivity(remarkUploading);
  const [remarkUploadError, setRemarkUploadError] = useState("");
  const [remarkUploadingFiles, setRemarkUploadingFiles] = useState<ProductImageUploadProgress[]>([]);

  async function handleRemarkUpload(files: FileList | null) {
    const selected = Array.from(files ?? []);
    if (!selected.length) {
      return;
    }

    setRemarkUploading(true);
    const uploads = selected.map((file, index) => ({
      id: `remark-image-upload-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
      file,
    }));
    setRemarkUploadingFiles(uploads.map(({ id, file }) => ({ id, name: file.name, progress: 0 })));
    setRemarkUploadError("");

    try {
      const results = await Promise.allSettled(
        uploads.map(({ id, file }) =>
          uploadProductImageAsset(file, {
            onUploadProgress: (progress) => {
              setRemarkUploadingFiles((current) => current.map((item) => (item.id === id ? { ...item, progress } : item)));
            },
          }),
        ),
      );
      const nextAssets = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      const firstError = results.find((result) => result.status === "rejected");

      if (nextAssets.length) {
        onRemarkImagesChange(
          [...detail.remarkImages, ...nextAssets.map((asset) => asset.thumbUrl || asset.originalUrl)],
          [...(detail.remarkImageAssets ?? []), ...nextAssets],
        );
      }

      if (firstError && firstError.status === "rejected") {
        setRemarkUploadError(firstError.reason instanceof Error ? firstError.reason.message : "图片上传失败。");
      }
    } finally {
      setRemarkUploading(false);
      setRemarkUploadingFiles([]);
    }
  }

  return (
    <div className="relative">
      <input
        ref={remarkUploadRef}
        className="hidden"
        type="file"
        accept="image/*"
        multiple
        onChange={(event) => {
          void handleRemarkUpload(event.target.files);
          event.currentTarget.value = "";
        }}
      />
      <table className="table-fixed overflow-hidden rounded-md border border-border text-left text-xs" style={{ width: tableWidth }}>
        <colgroup>
          <col style={{ width: 120 }} />
          <col style={{ width: 220 }} />
          <col style={{ width: 72 }} />
          {improvementColumns.map((column, index) => (
            <col key={column.field} style={{ width: improvementColumnWidths[index] }} />
          ))}
        </colgroup>
        <tbody>
          <tr>
            <ImprovementHeader colSpan={3}>使用人群</ImprovementHeader>
            <ImprovementHeader colSpan={3}>主要适用场景</ImprovementHeader>
            <ImprovementHeader colSpan={2}>目标销量</ImprovementHeader>
            <ImprovementHeader colSpan={2}>头部旺季平均销量</ImprovementHeader>
            <ImprovementHeader colSpan={2}>头部淡季平均销量</ImprovementHeader>
          </tr>
          <tr>
            <ImprovementCell colSpan={3}>
              <ImprovementInput value={improvement.audience} placeholder="填空格" onChange={(value) => onChange("audience", value)} />
            </ImprovementCell>
            <ImprovementCell colSpan={3}>
              <ImprovementInput value={improvement.scenario} placeholder="填空格" onChange={(value) => onChange("scenario", value)} />
            </ImprovementCell>
            <ImprovementCell colSpan={2} className="font-bold">
              <ImprovementInput value={improvement.targetSales} onChange={(value) => onChange("targetSales", value)} />
            </ImprovementCell>
            <ImprovementCell colSpan={2}>
              <ImprovementInput value={improvement.peakSales} onChange={(value) => onChange("peakSales", value)} />
            </ImprovementCell>
            <ImprovementCell colSpan={2}>
              <ImprovementInput value={improvement.offSeasonSales} onChange={(value) => onChange("offSeasonSales", value)} />
            </ImprovementCell>
          </tr>
          <tr>
            <td colSpan={12} className="border-b border-r border-border bg-white px-1 py-1 first:border-l">
              <PeakSeasonWeightMatrix
                value={improvement.peakSeasonWeights}
                onChange={onPeakSeasonWeightsChange}
                onReset={() => onPeakSeasonWeightsChange(createDefaultPeakSeasonWeights())}
              />
            </td>
          </tr>
          <tr>
            <ImprovementSubHeader>产品改进点</ImprovementSubHeader>
            <ImprovementSubHeader>差评</ImprovementSubHeader>
            <ImprovementSubHeader>数量</ImprovementSubHeader>
            {improvementColumns.map((column, index) => (
              <ImprovementSubHeader key={column.field} style={{ width: improvementColumnWidths[index], maxWidth: 300 }}>
                {column.field === "certification" ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span>{column.label}</span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-6 shrink-0 px-2 text-[11px]"
                        disabled={remarkUploading}
                        onClick={() => remarkUploadRef.current?.click()}
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        {remarkUploading ? "上传中" : "批量上传"}
                      </Button>
                    </div>
                    {remarkUploadError ? <p className="text-[10px] font-semibold text-danger">{remarkUploadError}</p> : null}
                  </div>
                ) : (
                  column.label
                )}
              </ImprovementSubHeader>
            ))}
          </tr>
          {visiblePainRows.map((pain, index) => {
            const improvementRow = getImprovementRow(improvement, index);

            return (
              <tr key={index}>
                <ImprovementCell className="text-center font-bold">差评点{index + 1}</ImprovementCell>
                <ImprovementCell>{pain?.summary ?? ""}</ImprovementCell>
                <ImprovementCell>{pain?.count ?? ""}</ImprovementCell>
                {improvementColumns.map((column, columnIndex) => (
                  <ImprovementCell key={column.field} style={{ width: improvementColumnWidths[columnIndex], maxWidth: 300 }}>
                    <ImprovementInput
                      multiline
                      width={improvementColumnWidths[columnIndex] - 16}
                      value={improvementRow[column.field]}
                      onChange={(value) => onRowChange(index, column.field, value)}
                    />
                  </ImprovementCell>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {remarkUploadingFiles.length ? (
        <div className="mt-2 grid max-w-[720px] gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {remarkUploadingFiles.map((upload) => (
            <ProductImageUploadProgressCard key={upload.id} upload={upload} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function getImprovementColumnWidth(improvement: TrialImprovement, rowCount: number, field: TrialImprovementCellKey) {
  const values = Array.from({ length: rowCount }, (_, index) => getImprovementRow(improvement, index)[field]);
  const longestLineLength = Math.max(
    0,
    ...values.flatMap((value) => value.split(/\r?\n/).map((line) => Array.from(line.trim()).length)),
  );

  if (longestLineLength === 0) {
    return 100;
  }

  return Math.min(300, Math.max(100, longestLineLength * 12 + 28));
}

function ImprovementHeader({
  children,
  className = "",
  colSpan,
  style,
}: {
  children: ReactNode;
  className?: string;
  colSpan?: number;
  style?: CSSProperties;
}) {
  return (
    <th
      colSpan={colSpan}
      style={style}
      className={`whitespace-normal break-words border-b border-r border-border bg-surface-muted px-2 py-2 font-bold leading-5 text-muted first:border-l ${className}`}
    >
      {children}
    </th>
  );
}

function ImprovementSubHeader({
  children,
  className = "",
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <td
      style={style}
      className={`whitespace-normal break-words border-b border-r border-border bg-surface-muted px-2 py-2 font-bold leading-5 text-muted first:border-l ${className}`}
    >
      {children}
    </td>
  );
}

function ImprovementCell({
  children,
  className = "",
  colSpan,
  style,
}: {
  children?: ReactNode;
  className?: string;
  colSpan?: number;
  style?: CSSProperties;
}) {
  return <td colSpan={colSpan} style={style} className={`h-9 border-b border-r border-border bg-white px-2 py-1 align-top text-foreground first:border-l ${className}`}>{children}</td>;
}

function ImprovementInput({
  value,
  onChange,
  placeholder,
  className = "w-full",
  multiline = false,
  width,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  multiline?: boolean;
  width?: number;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!multiline || !textareaRef.current) {
      return;
    }

    textareaRef.current.style.height = "32px";
    textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
  }, [multiline, value]);

  if (multiline) {
    return (
      <textarea
        ref={textareaRef}
        style={width ? { width } : undefined}
        className={`min-h-8 resize-none overflow-hidden whitespace-pre-wrap break-words rounded-md border border-border bg-white px-2 py-2 text-xs font-semibold leading-5 text-foreground outline-none placeholder:text-muted focus:border-brand ${className}`}
        value={value}
        placeholder={placeholder}
        rows={1}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <input
      className={`h-8 rounded-md border border-border bg-white px-2 text-xs font-semibold text-foreground outline-none placeholder:text-muted focus:border-brand ${className}`}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function PeakSeasonWeightMatrix({
  value,
  onChange,
  onReset,
}: {
  value: number[];
  onChange: (value: number[]) => void;
  onReset: () => void;
}) {
  const weights = peakSeasonMonths.map((_, index) => normalizePeakSeasonWeight(value[index] ?? 10));

  function updateMonth(index: number, weight: number) {
    const next = [...weights];
    next[index] = weight;
    onChange(next);
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-muted">旺季月份</div>
        <button
          type="button"
          className="rounded border border-border bg-white px-2 py-0.5 text-[11px] font-semibold text-muted hover:border-brand hover:text-brand"
          onClick={onReset}
        >
          清除
        </button>
      </div>
      <div className="overflow-auto rounded-md border border-border">
        <table className="w-max table-fixed border-collapse text-center text-xs">
          <colgroup>
            <col className="w-[50px]" />
            {peakSeasonMonths.map((month) => (
              <col key={month} className="w-[50px]" />
            ))}
          </colgroup>
          <tbody>
            {peakSeasonWeightLevels.map((weight) => (
              <tr key={weight}>
                <td className="h-8 border-r border-b border-border bg-surface-muted px-1 text-[11px] font-semibold text-muted">
                  {weight}
                </td>
                {weights.map((monthWeight, monthIndex) => {
                  const active = monthWeight >= weight;
                  const selected = monthWeight === weight;
                  return (
                    <td key={`${monthIndex}-${weight}`} className="border-r border-b border-border p-0 last:border-r-0">
                      <button
                        type="button"
                        aria-pressed={selected}
                        title={`${monthIndex + 1}月：${weight}`}
                        className={[
                          "flex h-8 w-full items-center justify-center border-0 text-[11px] font-semibold transition-colors",
                          active
                            ? selected
                              ? "bg-orange-500 text-white"
                              : "bg-orange-100 text-orange-900"
                            : "bg-white text-transparent hover:bg-surface-muted",
                        ].join(" ")}
                        onClick={() => updateMonth(monthIndex, weight)}
                      >
                        {selected ? weight : ""}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td className="h-8 border-r border-border bg-surface-muted px-1 text-[11px] font-semibold text-muted">权重</td>
              {peakSeasonMonths.map((month) => (
                <td key={`bottom-${month}`} className="h-8 border-r border-border bg-surface-muted px-1 text-[11px] font-semibold text-foreground last:border-r-0">
                  {month}月
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function normalizePeakSeasonWeight(value: number) {
  const rounded = Math.round(Number(value) || 0);
  if (rounded >= 10) {
    return Math.max(10, Math.min(100, rounded - (rounded % 10 || 0)));
  }

  if (rounded <= 5) {
    return Math.max(10, Math.min(100, rounded * 20));
  }

  return 10;
}

function KeywordBulkInput({ onApply }: { onApply: (keywords: TrialKeywordRow[]) => void }) {
  const [value, setValue] = useState("");

  function handleChange(nextValue: string) {
    setValue(nextValue);
    const keywords = parseKeywordBulkText(nextValue);
    if (keywords.length) {
      onApply(keywords);
    }
  }

  return (
    <label className="flex h-full flex-col text-xs font-semibold text-muted">
      批量输入关键词
      <textarea
        className="mt-1 min-h-[240px] flex-1 w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground outline-none focus:border-brand"
        value={value}
        placeholder={"espresso shot mirror 0.2 456 1879\nespresso mirror 0.49 1539 1155349\n\n或旧格式：\nespresso shot mirror\n0.63\n488\n1756622"}
        onChange={(event) => handleChange(event.target.value)}
      />
    </label>
  );
}

function parseKeywordBulkText(value: string): TrialKeywordRow[] {
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const rows = lines.map(parseKeywordSingleLine);

  if (rows.every((row): row is TrialKeywordRow => Boolean(row))) {
    return rows;
  }

  // Preserve the legacy four-lines-per-keyword format when every metric line is numeric.
  const isLegacyFormat = lines.length > 0 && lines.length % 4 === 0 && Array.from({ length: lines.length / 4 }, (_, index) => {
    const offset = index * 4;
    return [lines[offset + 1], lines[offset + 2], lines[offset + 3]].every((line) => Number.isFinite(Number(line)));
  }).every(Boolean);

  if (isLegacyFormat) {
    return Array.from({ length: lines.length / 4 }, (_, index) => {
      const offset = index * 4;
      return {
        keyword: lines[offset],
        cpc: Number(lines[offset + 1]) || 0,
        monthlySearches: Number(lines[offset + 2]) || 0,
        abaRank: Number(lines[offset + 3]) || 0,
      };
    });
  }

  // Plain keyword input maps one non-empty line to one generated row.
  return lines.map((line, index) => rows[index] ?? ({ keyword: line, cpc: 0, monthlySearches: 0, abaRank: 0 }));
}

function parseKeywordSingleLine(line: string): TrialKeywordRow | null {
  const parts = line.split(/\s+/);
  if (parts.length < 4) {
    return null;
  }

  const cpc = Number(parts.at(-3));
  const monthlySearches = Number(parts.at(-2));
  const abaRank = Number(parts.at(-1));
  if (![cpc, monthlySearches, abaRank].every(Number.isFinite)) {
    return null;
  }

  return {
    keyword: parts.slice(0, -3).join(" "),
    cpc,
    monthlySearches,
    abaRank,
  };
}

function buildImprovementPainRows(detail: TrialProductDraft) {
  const grouped = new Map<string, { summary: string; count: number; originalIndex: number }>();

  detail.competitors.forEach((competitor) => {
    (["negativePoint1", "negativePoint2", "negativePoint3", "negativePoint4", "negativePoint5"] as const).forEach((field) => {
      const parsed = parseNegativePointValue(competitor[field]);
      if (parsed.summary || parsed.count) {
        const summary = parsed.summary.trim();
        const key = normalizePainSummary(summary) || `__empty_${grouped.size}`;
        const count = parseCount(parsed.count);
        const existing = grouped.get(key);

        if (existing) {
          existing.count += count;
        } else {
          grouped.set(key, { summary, count, originalIndex: grouped.size });
        }
      }
    });
  });

  return Array.from(grouped.values())
    .sort((left, right) => right.count - left.count || left.originalIndex - right.originalIndex)
    .map((row) => ({ summary: row.summary, count: row.count ? String(row.count) : "" }))
    .slice(0, 5);
}

function normalizePainSummary(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function parseCount(value: string) {
  const count = Number(value);
  return Number.isFinite(count) ? count : 0;
}

// A single review original may itself contain line breaks (e.g. pasted straight
// from Amazon). The persisted value uses real newlines as the *record separator*
// between the summary line and each original, so we escape line breaks *inside*
// one original on write and unescape them on read. Without this, one pasted
// multi-line review silently becomes several separate originals.
// Escaping is applied in this order so it stays reversible even if the text
// already contains backslashes: "\" -> "\\" first, then "\n" -> "\n" (literal).
function encodeOriginalLine(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n");
}

function decodeOriginalLine(value: string): string {
  // Single pass is required: sequential replaces would misread an escaped
  // backslash followed by "n" as a newline. Scan left to right instead:
  // "\\" -> "\" and "\n" (literal) -> real newline.
  return value.replace(/\\(\\|n)/g, (_match, escaped: string) => (escaped === "n" ? "\n" : "\\"));
}

function parseNegativePointValue(value: string) {
  const lines = value.split("\n").map((line) => line.trim()).filter(Boolean);
  const firstLine = lines[0] ?? "";
  const match = firstLine.match(/^(.*?)[（(]([0-9]+)[）)]$/);
  const count = match ? match[2] : "";
  const originals = lines.slice(match || firstLine ? 1 : 0).map(decodeOriginalLine);

  return {
    summary: match ? match[1].trim() : firstLine,
    count,
    originals: normalizeOriginalsLength(originals, parseOriginalCount(count)),
  };
}

function buildNegativePointValue(value: { summary: string; count: string; originals: string[] }) {
  const title = value.count.trim() ? `${value.summary.trim()}（${value.count.trim()}）` : value.summary.trim();
  return [title, ...value.originals.map((item) => encodeOriginalLine(item.trim())).filter(Boolean)].filter(Boolean).join("\n");
}

function parseOriginalCount(count: string) {
  const value = Number(count);
  if (!Number.isFinite(value) || value <= 0) {
    return 1;
  }

  return Math.min(Math.floor(value), 100);
}

function normalizeOriginalsLength(originals: string[], count: number) {
  return Array.from({ length: Math.max(count, originals.length) }, (_, index) => originals[index] ?? "");
}
