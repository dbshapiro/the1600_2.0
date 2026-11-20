import "server-only";
import { PDF_MIME } from "@/lib/import/files";
import type { ToolFile } from "@/components/admin/pdf-images/PdfImageTool";
import { sentStatus, toolEntries } from "./service";

/** Shape a job's PDF files for <PdfImageTool>, including which "sent to" records are still live. */
export async function toolFiles(files: { id: string; filename: string; mime: string; images: unknown }[]): Promise<ToolFile[]> {
  const out: ToolFile[] = [];
  for (const f of files) {
    if (f.mime !== PDF_MIME) continue;
    const entries = toolEntries(f.images);
    out.push({ id: f.id, filename: f.filename, entries, sentActive: await sentStatus(entries) });
  }
  return out;
}
