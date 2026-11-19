/**
 * Shape of one parsed article in ImportItem.data. Both the Gemini parser and
 * the heuristic fallback produce this; the review screen edits it; "Create
 * drafts" turns it into real Article rows.
 */
export type ParsedArticle = {
  title: string;
  subtitle: string;
  /** Raw writer names as printed, e.g. ["Katie Liang ‘27", "Leslie Rosoff ‘27"] */
  writers: string[];
  /** Plain text, paragraphs separated by a blank line. */
  body: string;
  citations: string;
  imageCaption: string;
  imageAttribution: string;
  /** 1-based page numbers the article appears on. */
  pages: number[];
  /** Id of the chosen extracted image (see ImportFile.images), or null. */
  imageId: string | null;
  /** Gemini's description of the article's photo, used to help pick an image. */
  imageDescription: string;
  /** Category names suggested by the parser (matched to existing categories when possible). */
  suggestedCategories: string[];
  /** Category ids chosen in review. */
  categoryIds: string[];
  /** Custom-field values keyed by FieldDefinition.key */
  customValues: Record<string, unknown>;
  /** Parser confidence / warnings shown in the review screen. */
  warnings: string[];
  /** Whether the manager has excluded this item from draft creation. */
  skip: boolean;
  /** Edition chosen in review (defaults to the job's / parsed edition). */
  editionId?: string | null;
  /** A Media row uploaded in review instead of an extracted image (wins over imageId). */
  mediaId?: string | null;
  /** URL of mediaId, so the review screen can show it without another lookup. */
  mediaUrl?: string | null;
};

export type ExtractedImage = {
  id: string;
  page: number;
  url: string;
  width: number;
  height: number;
  /** Where the image sits on its page, in PDF points (absent for Word images). */
  bbox?: { x: number; y: number; w: number; h: number };
};

export type PagePreview = { page: number; url: string; width?: number; height?: number };

export function emptyParsedArticle(partial: Partial<ParsedArticle> = {}): ParsedArticle {
  return {
    title: "",
    subtitle: "",
    writers: [],
    body: "",
    citations: "",
    imageCaption: "",
    imageAttribution: "",
    pages: [],
    imageId: null,
    imageDescription: "",
    suggestedCategories: [],
    categoryIds: [],
    customValues: {},
    warnings: [],
    skip: false,
    ...partial,
  };
}
