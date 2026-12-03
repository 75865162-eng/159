import { useEffect, useState } from "react";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import { buildAmazonLink, buildAmazonSearchLink } from "./product-workbench-utils";

export function LabeledInput({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  size = "default",
  searchLink,
  searchLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  size?: "default" | "compact";
  searchLink?: string;
  searchLabel?: string;
}) {
  const isNumberInput = type === "number";
  const heightClass = size === "compact" ? "h-8" : "h-10";
  const [numberText, setNumberText] = useState(value);

  useEffect(() => {
    if (isNumberInput) {
      setNumberText(value);
    }
  }, [isNumberInput, value]);

  return (
    <label className="text-xs font-semibold text-muted">
      {label}
      <div className={`mt-1 flex items-center gap-2 ${searchLink === undefined ? "block" : ""}`}>
        <input
          className={`${heightClass} ${searchLink === undefined ? "w-full" : "min-w-0 flex-1"} rounded-md border border-border bg-white px-3 text-sm text-foreground outline-none focus:border-brand`}
          type={isNumberInput ? "text" : type}
          inputMode={isNumberInput ? "decimal" : undefined}
          value={isNumberInput ? numberText : value}
          placeholder={placeholder}
          onChange={(event) => {
            if (isNumberInput) {
              setNumberText(event.target.value);
              return;
            }
            onChange(event.target.value);
          }}
          onBlur={() => {
            if (isNumberInput) {
              onChange(numberText);
            }
          }}
          onKeyDown={(event) => {
            if (isNumberInput && event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />
        {searchLink === undefined ? null : <AmazonSearchLinkButton keyword={searchLink} label={searchLabel} />}
      </div>
    </label>
  );
}

export function ReadonlyMetric({ value }: { value: string | number }) {
  const text = typeof value === "number" ? value.toFixed(2) : value;
  return <td className="px-2 py-2 font-semibold text-muted metric-tabular">{text}</td>;
}

export function SmallInput({
  value,
  onChange,
  type = "text",
  compact = false,
}: {
  value: string | number;
  onChange: (value: string) => void;
  type?: string;
  compact?: boolean;
}) {
  const isNumberInput = type === "number";
  const [numberText, setNumberText] = useState(String(value));

  useEffect(() => {
    if (isNumberInput) {
      setNumberText(String(value));
    }
  }, [isNumberInput, value]);

  return (
    <input
      className={`h-8 rounded-md border border-border bg-white px-2 text-xs text-foreground outline-none focus:border-brand ${compact ? "w-[60px] min-w-[60px]" : "w-full min-w-[88px]"}`}
      type={isNumberInput ? "text" : type}
      inputMode={isNumberInput ? "decimal" : undefined}
      value={isNumberInput ? numberText : value}
      onChange={(event) => {
        if (isNumberInput) {
          setNumberText(event.target.value);
          return;
        }
        onChange(event.target.value);
      }}
      onBlur={() => {
        if (isNumberInput) {
          onChange(numberText);
        }
      }}
      onKeyDown={(event) => {
        if (isNumberInput && event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export function DecimalInput({
  value,
  onChange,
  compact = false,
  fluid = false,
}: {
  value: number;
  onChange: (value: number) => void;
  compact?: boolean;
  fluid?: boolean;
}) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  function commit(nextText: string) {
    const normalized = nextText.trim();
    const parsed = normalized === "" ? 0 : Number(normalized);
    onChange(Number.isFinite(parsed) ? parsed : value);
  }

  return (
    <input
      className={`h-8 rounded-md border border-border bg-white px-2 text-xs text-foreground outline-none focus:border-brand ${fluid ? "w-full min-w-0" : compact ? "w-[60px] min-w-[60px]" : "w-full min-w-[88px]"}`}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => commit(text)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export function SmallTextarea({
  value,
  onChange,
  size = "default",
  disabled = false,
  fluid = false,
}: {
  value: string | number;
  onChange: (value: string) => void;
  size?: "default" | "compact" | "negative" | "supplierCompact" | "supplierMedium" | "supplierWide";
  disabled?: boolean;
  fluid?: boolean;
}) {
  const heightClass =
    size === "compact"
      ? "h-[150px]"
      : size === "negative"
        ? "h-[180px]"
        : size === "supplierCompact" || size === "supplierMedium" || size === "supplierWide"
          ? "h-[50px]"
          : "min-h-20";
  const widthClass = fluid
    ? "w-full min-w-0"
    : size === "compact"
      ? "w-[60px] min-w-[60px]"
      : size === "negative"
        ? "w-[150px] min-w-[150px]"
        : size === "supplierCompact"
          ? "w-[50px] min-w-[50px]"
          : size === "supplierMedium"
            ? "w-[150px] min-w-[150px]"
            : size === "supplierWide"
              ? "w-[180px] min-w-[180px]"
              : "w-full min-w-[120px]";
  const sizeClass = `${heightClass} ${widthClass}`;

  return (
    <textarea
      className={`${sizeClass} rounded-md border border-border px-2 py-2 text-xs outline-none focus:border-brand ${disabled ? "cursor-not-allowed bg-surface-muted text-muted" : "bg-white text-foreground"}`}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function ExternalLinkButton({ href }: { href: string }) {
  const normalized = href.trim();
  const safeHref = normalized.startsWith("http://") || normalized.startsWith("https://") ? normalized : "";

  return (
    <a
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border ${safeHref ? "text-brand hover:border-brand" : "pointer-events-none text-muted opacity-50"}`}
      href={safeHref || "#"}
      target="_blank"
      rel="noreferrer"
      title="打开供应商链接"
    >
      <ExternalLink className="h-4 w-4" />
    </a>
  );
}

export function AmazonLinkButton({ asin }: { asin: string }) {
  const href = buildAmazonLink(asin);
  return (
    <a
      className={`inline-flex h-8 w-full items-center justify-center gap-1 rounded-md border border-border text-xs font-semibold ${href ? "text-brand hover:border-brand" : "pointer-events-none text-muted opacity-50"}`}
      href={href || "#"}
      target="_blank"
      rel="noreferrer"
      title="打开 Amazon 链接"
    >
      <ExternalLink className="h-3.5 w-3.5" />
      打开
    </a>
  );
}

export function AmazonSearchLinkButton({ keyword, label = "在 Amazon 搜索关键词" }: { keyword: string; label?: string }) {
  const href = buildAmazonSearchLink(keyword);
  return (
    <a
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border ${href ? "text-brand hover:border-brand" : "pointer-events-none text-muted opacity-50"}`}
      href={href || "#"}
      target="_blank"
      rel="noreferrer"
      title={label}
      aria-label={label}
    >
      <ArrowUpRight className="h-4 w-4" />
    </a>
  );
}
