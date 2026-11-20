/**
 * Shapes shared by the PDF image tool's server code and its client UI.
 * No imports with side effects here, so client components can import it.
 */
import type { ExtractedImage } from "@/lib/import/types";

/** A rectangle in PDF points (1/72 inch), origin top-left of the page. */
export type BBox = { x: number; y: number; w: number; h: number };

/** One spot where an embedded image is drawn. */
export type Placement = {
  page: number;
  /** The whole image's footprint on the page. */
  bbox: BBox;
  /** The part that's actually visible (after clipping / running off the page). */
  visibleBbox: BBox;
};

/** Where an image has been sent, so the tool can show it and undo it. */
export type SentRecord = {
  /** "item" = ImportItem main photo (via setImportItemImage); "article" = Article directly. */
  target: "item" | "article";
  mode: "main" | "inline";
  itemId?: string;
  articleId?: string;
  title: string;
  mediaId: string;
  mediaUrl: string;
  at: string;
};

/**
 * One entry of ImportFile.images, as written by this tool. It's a superset of
 * ExtractedImage (id, page, url, width, height, bbox), so code that only
 * knows ExtractedImage keeps working.
 */
export type PdfImageEntry = ExtractedImage & {
  kind: "embedded" | "region";
  /** sha1 of the decoded pixels (embedded) or of the rendered region's pixels. */
  sourceHash: string;
  mime: "image/jpeg" | "image/png";
  bytes: number;
  /** Embedded images smaller than 100 px on either side (icons, QR codes, logos). */
  small?: boolean;
  /** Embedded: every place this exact image is drawn (deduped by pixel hash). */
  placements?: Placement[];
  /** Embedded: the layout shows only part of the image (crop / clip). */
  cropped?: boolean;
  /** Region: the DPI it was rendered at. */
  dpi?: number;
  /** Region made with "crop to placed area": the embedded image it came from. */
  sourceImageId?: string;
  /** Media row made the first time this image was sent anywhere (reused afterwards). */
  mediaId?: string;
  mediaUrl?: string;
  sentTo?: SentRecord[];
  createdAt: string;
};

export function isToolEntry(x: unknown): x is PdfImageEntry {
  return !!x && typeof x === "object" && ((x as PdfImageEntry).kind === "embedded" || (x as PdfImageEntry).kind === "region");
}

/**
 * Standalone uploads (/admin/media/pdf-images) are stored as an ImportJob so
 * no schema change is needed. They are marked with this exact string in
 * ImportJob.error (plus kind SINGLE, status DONE, and no ImportItems).
 * The import list should hide jobs where error === TOOL_ONLY_JOB_MARKER.
 */
export const TOOL_ONLY_JOB_MARKER = "pdf-image-tool";

export function isToolOnlyJob(job: { error: string }) {
  return job.error === TOOL_ONLY_JOB_MARKER;
}

/** Page previews for the region tool are rendered at this scale (144 DPI). */
export const PREVIEW_SCALE = 2;
export const DEFAULT_DPI = 300;
export const MIN_PHOTO_PX = 100;
