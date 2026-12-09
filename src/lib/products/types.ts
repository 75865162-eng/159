import type { AmazonProductReadRow } from "@/lib/operations/amazon-products";
import type { ProductVideoPlanDraft } from "@/lib/products/video-plan";

export type ProductStatus =
  | "pending"
  | "developing"
  | "ops_review"
  | "design_in_progress"
  | "listing_confirming"
  | "listed"
  | "canceled"
  | "delisted"
  | "patent_risk";

export type ProductSizeCm = {
  length: number;
  width: number;
  height: number;
};

export type ProductWorkflowStage =
  | "selection_pending"
  | "ops_confirming"
  | "design_in_progress"
  | "design_review"
  | "done"
  | "blocked";

export type ProductWorkflowRole = "selection" | "operations_supervisor" | "operations" | "designer";

export type ProductWorkflowEvent = {
  id: string;
  stage: ProductWorkflowStage;
  stageLabel: string;
  actorUserId?: string;
  actorName?: string;
  assigneeName?: string;
  note?: string;
  createdAt: string;
};

export type ProductOperationStageId =
  | "selection_data"
  | "backend_upload"
  | "order"
  | "image_request"
  | "copywriting"
  | "design"
  | "final_sample_confirmation"
  | "shipping"
  | "keyword_research"
  | "listing";

export type ProductOperationStageStatus = "not_started" | "in_progress" | "completed" | "blocked";

export type ProductOperationStageEvidence = {
  fileId?: string;
  fileName: string;
  fileType: string;
  fileSize?: number;
  downloadUrl?: string;
  thumbUrl?: string;
  fileDataUrl?: string;
  uploadedAt: string;
};

export type ProductOperationStage = {
  id: ProductOperationStageId;
  status: ProductOperationStageStatus;
  owner: string;
  plannedAt: string;
  completedAt: string;
  note: string;
  updatedAt: string;
  evidenceFile?: ProductOperationStageEvidence;
};

export type ProductOperationProgressEvent = {
  id: string;
  changedAt: string;
  changedByUserId?: string;
  changedBy: string;
  summary: string;
};

export type ProductOperationProgress = {
  orderQuantity: number;
  shipDate: string;
  forecastMonthlySales: number;
  forecastPrice: number;
  stages: ProductOperationStage[];
  updatedAt: string;
  updatedByUserId?: string;
  updatedBy: string;
  history: ProductOperationProgressEvent[];
};

export type ProductFileAsset = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  storageType: "local" | "s3" | "r2";
  uploadedAt: string;
  downloadUrl: string;
};

export type ProductImageAsset = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  storageType: "local" | "s3" | "r2";
  uploadedAt: string;
  thumbUrl: string;
  previewUrl?: string;
  previewFileId?: string;
  originalUrl: string;
  thumbFileId?: string;
  downloadUrl?: string;
};

export type ProductPatentAttachment = ProductFileAsset & {
  thumbUrl?: string;
  originalUrl?: string;
  thumbFileId?: string;
  previewUrl?: string;
  previewFileId?: string;
};

export type ProductPatentSearchChannel = {
  id: string;
  name: string;
  keywords: string[];
  note: string;
  imageAssets: ProductPatentAttachment[];
};

export type ProductPatentRecord = {
  id: string;
  patentNumber: string;
  patentType: string;
  relatedUrl: string;
  note: string;
  attachments: ProductPatentAttachment[];
};

export type ProductPatentInformation = {
  searchChannels: ProductPatentSearchChannel[];
  patents: ProductPatentRecord[];
};

export type Product = {
  amazonSnapshots?: AmazonProductReadRow[];
  amazonSnapshotError?: string;
  id: string;
  revision?: number;
  sku: string;
  chineseName: string;
  englishName: string;
  image?: string;
  imageFileId?: string;
  asin: string;
  developer: string;
  purchasePrice: number;
  status: ProductStatus;
  source?: "dashboard";
  supplierName: string;
  supplierUrl: string;
  specs: string;
  purchaseLeadTime: string;
  createdAt: string;
  keywords: string;
  note: string;
  cancelReason: string;
  hsCode: string;
  images: string[];
  imageAssets?: ProductImageAsset[];
  // Preview (1600px) fileIds for the main image and competitor hot variants,
  // returned by the lightweight list query so the browser can warm them while
  // idle after the list thumbnails are visible. Never persisted as product data.
  warmFileIds?: string[];
  // First competitor hot-variant thumbnail fileId, used only as a display
  // fallback in the list when the product has no main image. Never persisted.
  fallbackImageFileId?: string;
  // 区域1利润试算第一行的海运毛利率，仅列表展示，由列表API计算，不持久化。
  grossMargin?: string;
  competitorAsins: string[];
  productWeightG: number;
  packageWeightG: number;
  productSizeCm: ProductSizeCm;
  packageSizeCm: ProductSizeCm;
  selectionOwner?: string;
  opsAssignee?: string;
  opsAssignees?: string[];
  designerAssignee?: string;
  designerAssignees?: string[];
  editableBy?: string[];
  viewableBy?: string[];
  workflowStage?: ProductWorkflowStage;
  workflowStartedAt?: string;
  workflowDueAt?: string;
  workflowUpdatedAt?: string;
  workflowReminderAt?: string;
  workflowHistory?: ProductWorkflowEvent[];
  currentOwner?: string;
  isOverdue?: boolean;
  operationsProgress?: ProductOperationProgress;
  conclusionExcelFile?: ProductFileAsset;
  patentInformation?: ProductPatentInformation;
  videoPlan?: ProductVideoPlanDraft;
};

export type ProductDraft = Omit<Product, "id"> & {
  id?: string;
};

export type ProductListItem = {
  amazonSnapshots?: AmazonProductReadRow[];
  amazonSnapshotError?: string;
  id: string;
  sku: string;
  chineseName: string;
  englishName: string;
  image?: string;
  imageFileId?: string;
  // Preview (1600px) fileIds for main image + competitor hot variants, used by
  // the client to warm detail previews during list idle time.
  warmFileIds?: string[];
  // First competitor hot-variant thumbnail, display fallback when no main image.
  fallbackImageFileId?: string;
  asin?: string;
  status: ProductStatus;
  currentOwner: string;
  isOverdue?: boolean;
  updatedAt: string;
  createdAt?: string;
  purchasePrice?: number;
  supplierName?: string;
  specs?: string;
  // 区域1利润试算第一行的海运毛利率（列表「毛利率」列展示）。
  grossMargin?: string;
  keywords?: string;
  note?: string;
  selectionOwner?: string;
  opsAssignee?: string;
  designerAssignee?: string;
  workflowStage?: ProductWorkflowStage;
  workflowDueAt?: string;
};

export type ProductListSummary = {
  total: number;
  developing: number;
  opsReview: number;
  designInProgress: number;
  operationsProgress: number;
  overdue: number;
};
