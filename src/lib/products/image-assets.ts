import type { ProductImageAsset, ProductPatentAttachment } from "@/lib/products/types";
import { PRODUCT_ATTACHMENT_MAX_BYTES, productAttachmentSizeError } from "@/lib/products/file-assets";

export function safeProductImageUrl(value?: string) {
  const normalized = value?.trim() ?? "";
  return normalized && !normalized.startsWith("data:") ? normalized : "";
}

export function isPlaceholderProductImageAssetId(value?: string) {
  return Boolean(value?.trim().startsWith("product-image-"));
}

function productImageFileDownloadUrl(fileId?: string) {
  const normalized = fileId?.trim();
  return normalized && !isPlaceholderProductImageAssetId(normalized)
    ? `/api/products/file-assets/${encodeURIComponent(normalized)}/download`
    : "";
}

function attachmentExtensionForMimeType(mimeType: string) {
  switch (mimeType.toLowerCase()) {
    case "image/avif":
      return ".avif";
    case "image/gif":
      return ".gif";
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "application/pdf":
      return ".pdf";
    case "text/csv":
      return ".csv";
    default:
      return "";
  }
}

export function ensureProductAttachmentFileName(fileName: string, mimeType: string) {
  if (/\.[a-z0-9]+$/i.test(fileName)) {
    return fileName;
  }

  return `${fileName}${attachmentExtensionForMimeType(mimeType)}`;
}

export function getProductListImage(product: { imageAssets?: ProductImageAsset[]; image?: string; images?: string[] }) {
  for (const asset of product.imageAssets ?? []) {
    const image = safeProductImageUrl(asset.thumbUrl)
      || productImageFileDownloadUrl(asset.thumbFileId)
      || productImageFileDownloadUrl(asset.id)
      || safeProductImageUrl(asset.originalUrl)
      || safeProductImageUrl(asset.downloadUrl);
    if (image) {
      return image;
    }
  }

  return safeProductImageUrl(product.image)
    || (product.images ?? []).map((image) => safeProductImageUrl(image)).find(Boolean)
    || "";
}

export function getProductOriginalImage(product: { imageAssets?: ProductImageAsset[]; image?: string; images?: string[] }) {
  for (const asset of product.imageAssets ?? []) {
    const image = safeProductImageUrl(asset.originalUrl)
      || safeProductImageUrl(asset.downloadUrl)
      || productImageFileDownloadUrl(asset.id)
      || safeProductImageUrl(asset.thumbUrl)
      || productImageFileDownloadUrl(asset.thumbFileId);
    if (image) {
      return image;
    }
  }

  return safeProductImageUrl(product.image)
    || (product.images ?? []).map((image) => safeProductImageUrl(image)).find(Boolean)
    || "";
}

export function getProductAssetDownloadUrl(
  asset?: Pick<ProductImageAsset, "id" | "downloadUrl" | "originalUrl" | "previewUrl" | "thumbFileId" | "thumbUrl">,
) {
  if (!asset) {
    return "";
  }

  return safeProductImageUrl(asset.previewUrl)
    || safeProductImageUrl(asset.originalUrl)
    || safeProductImageUrl(asset.downloadUrl)
    || productImageFileDownloadUrl(asset.id)
    || productImageFileDownloadUrl(asset.thumbFileId)
    || safeProductImageUrl(asset.thumbUrl)
    || "";
}

export type ProductUploadOptions = {
  onUploadProgress?: (progress: number) => void;
  signal?: AbortSignal;
};

export function appendCurrentWorkspaceScope(formData: FormData) {
  if (typeof window === "undefined") {
    return formData;
  }

  try {
    const stored = window.localStorage.getItem("amazon_bulk_ad_workspace_scope");
    const scope = stored
      ? (JSON.parse(stored) as Partial<Record<"workspaceId" | "accountId" | "marketplace", unknown>>)
      : {};

    for (const field of ["workspaceId", "accountId", "marketplace"] as const) {
      const value = typeof scope[field] === "string" ? scope[field].trim() : "";
      if (value && !formData.has(field)) {
        formData.append(field, value);
      }
    }
  } catch {
    // Keep upload usable when local workspace state is unavailable or malformed.
  }

  return formData;
}

export async function uploadProductAttachmentAsset(file: File, options?: ProductUploadOptions) {
  if (file.size > PRODUCT_ATTACHMENT_MAX_BYTES) {
    throw new Error(productAttachmentSizeError(file.name, file.size));
  }

  const formData = new FormData();
  formData.append("file", file);
  const data = await uploadProductFormData("/api/products/file-assets/upload", appendCurrentWorkspaceScope(formData), options);

  if (!data.response.ok || !data.body.asset?.id) {
    throw new Error(data.body.error?.trim() || "图片上传失败（服务器暂时繁忙），请重新上传后再保存。");
  }

  return data.body.asset;
}

export async function uploadProductImageAsset(file: File, options?: ProductUploadOptions) {
  return uploadProductAttachmentAsset(file, options);
}

export async function uploadProductPatentAttachment(file: File, options?: ProductUploadOptions): Promise<ProductPatentAttachment> {
  if (file.size > PRODUCT_ATTACHMENT_MAX_BYTES) throw new Error(productAttachmentSizeError(file.name, file.size));
  const formData = appendCurrentWorkspaceScope(new FormData());
  formData.append("file", file);
  const data = await uploadProductFormData("/api/products/patent-files/upload", formData, options);
  if (!data.response.ok || !data.body.asset?.id) throw new Error(data.body.error || "专利附件上传失败。");
  return data.body.asset as ProductPatentAttachment;
}

export async function uploadDataUrlAsProductAttachment(value: string, fileName: string) {
  if (!value.startsWith("data:")) {
    return undefined;
  }

  const match = value.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!match) {
    throw new Error(`${fileName} 图片数据格式无效，请重新上传。`);
  }

  const mimeType = match[1] || "application/octet-stream";
  const isBase64 = Boolean(match[2]);
  const body = match[3] || "";
  const bytes = isBase64
    ? Uint8Array.from(atob(body), (character) => character.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(body));
  if (bytes.byteLength > PRODUCT_ATTACHMENT_MAX_BYTES) {
    throw new Error(productAttachmentSizeError(fileName, bytes.byteLength));
  }

  return uploadProductAttachmentAsset(new File([bytes], ensureProductAttachmentFileName(fileName, mimeType), { type: mimeType }));
}

type ProductUploadResponse = {
  response: { ok: boolean; status: number };
  body: {
    asset?: ProductImageAsset & { downloadUrl?: string; url?: string };
    error?: string;
  };
};

export function isRetryableUploadFailure(result: ProductUploadResponse | Error): boolean {
  // 网络层错误（onerror）值得重试。
  if (result instanceof Error) {
    return !/已取消/.test(result.message);
  }
  // 只在明确的临时性失败上重试：5xx、空响应体（status 0）、或 200 但返回空内容。
  const { status, ok } = result.response;
  if (!ok && (status === 0 || status >= 500)) return true;
  if (ok && !result.body.asset?.id && Object.keys(result.body).length === 0) return true;
  return false;
}

function uploadProductFormDataOnce(
  url: string,
  formData: FormData,
  options?: ProductUploadOptions,
): Promise<ProductUploadResponse> {
  if (typeof XMLHttpRequest === "undefined") {
    return (async () => {
      const response = await fetch(url, { method: "POST", body: formData });
      const body = (await response.json().catch(() => ({}))) as ProductUploadResponse["body"];
      return { response: { ok: response.ok, status: response.status }, body };
    })();
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options?.onUploadProgress?.(Math.max(0, Math.min(1, event.loaded / event.total)));
      }
    };
    xhr.onload = () => {
      let body: ProductUploadResponse["body"] = {};
      try {
        body = JSON.parse(xhr.responseText) as typeof body;
      } catch {
        // The caller turns an empty or invalid response into its standard upload error.
      }
      resolve({
        response: { ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status },
        body,
      });
    };
    xhr.onerror = () => reject(new Error("商品附件上传失败。"));
    xhr.onabort = () => reject(new Error("商品附件上传已取消。"));
    xhr.send(formData);
  });
}

async function uploadProductFormData(
  url: string,
  formData: FormData,
  options?: ProductUploadOptions,
): Promise<ProductUploadResponse> {
  const maxAttempts = 3;
  let lastFailure: ProductUploadResponse | Error | undefined;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (options?.signal?.aborted) {
      throw new Error("商品附件上传已取消。");
    }
    try {
      const result = await uploadProductFormDataOnce(url, formData, options);
      if (result.response.ok && result.body.asset?.id) {
        return result;
      }
      lastFailure = result;
      if (!isRetryableUploadFailure(result)) {
        return result;
      }
    } catch (error) {
      lastFailure = error instanceof Error ? error : new Error("商品附件上传失败。");
      if (!isRetryableUploadFailure(lastFailure)) {
        throw lastFailure;
      }
    }

    if (attempt < maxAttempts - 1) {
      options?.onUploadProgress?.(0);
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }

  if (lastFailure instanceof Error) {
    throw lastFailure;
  }
  return lastFailure as ProductUploadResponse;
}
