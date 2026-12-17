import type { Product } from "@/lib/products/types";

/**
 * Server-owned fields must never take the client's value during a conflict
 * merge. They are re-derived by saveProductRecord (revision/id/ownership) or
 * fixed at creation; letting a stale client payload overwrite them would
 * corrupt the record.
 */
const SERVER_OWNED_KEYS = new Set<string>([
  "id",
  "revision",
  "createdAt",
  "createdById",
  "currentOwnerId",
]);

export type ProductConflictMergeResult = {
  product: Product;
  /** Top-level keys the user actually edited (form differs from base). */
  changedKeys: string[];
};

/**
 * Three-way merge for an edit submitted against a stale revision.
 *
 * - base   = snapshot the user opened (from DataChangeVersion at product.revision)
 * - form   = what the user just submitted
 * - latest = authoritative server record right now
 *
 * Field rule (whole value / array / object): if the user did not touch a key
 * (form == base), keep latest's value; if the user edited it, take form's value.
 * This preserves concurrent edits on *other* fields while never discarding the
 * user's own edits. Server-owned keys are always excluded so the save pipeline
 * re-derives them. Status transitions and conclusion-Excel requirements are
 * still validated downstream against the merged product.
 */
export function mergeProductFieldsOnConflict(input: {
  base: Product;
  form: Product;
  latest: Product;
}): ProductConflictMergeResult {
  const { base, form, latest } = input;
  const merged: Record<string, unknown> = { ...(latest as Record<string, unknown>) };
  const changedKeys: string[] = [];

  const baseRecord = base as Record<string, unknown>;
  const formRecord = form as Record<string, unknown>;

  for (const key of Object.keys(formRecord)) {
    if (SERVER_OWNED_KEYS.has(key)) continue;
    const baseValue = JSON.stringify(baseRecord[key]);
    const formValue = JSON.stringify(formRecord[key]);
    if (baseValue === formValue) continue; // untouched by user -> keep latest
    merged[key] = formRecord[key];
    changedKeys.push(key);
  }

  return { product: merged as Product, changedKeys };
}
