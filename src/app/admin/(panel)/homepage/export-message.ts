import type { CardMap, HomepageLayoutData } from "@/lib/homepage/types";

// Exporting draws the page in a hidden <iframe> (src/app/preview/export). The
// editor and that page talk with window.postMessage:
//   frame → editor: EXPORT_READY, when it can receive a layout
//   editor → frame: ExportLayout
//   frame → editor: EXPORT_DRAWN, when the layout is on the page

export const EXPORT_URL = "/preview/export";
export const EXPORT_READY = "homepage-export-ready";
export const EXPORT_DRAWN = "homepage-export-drawn";
export type ExportLayout = { type: "homepage-export-layout"; cards: CardMap } & HomepageLayoutData;
