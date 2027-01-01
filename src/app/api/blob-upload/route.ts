import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getAdminOrNull } from "@/lib/auth";

export const runtime = "nodejs";

/**
 * Issues short-lived tokens so the browser can upload big PDFs straight to
 * Vercel Blob, bypassing Vercel's 4.5 MB request-body limit.
 *
 * This lives outside /api/admin on purpose: middleware guards /api/admin/*,
 * and Vercel's upload-completed webhook arrives without our cookie. We don't
 * use that webhook (the browser POSTs the blob URL to /api/admin/import
 * afterwards), but token generation still checks the admin session itself.
 */
export async function POST(request: Request) {
  const body = (await request.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!(await getAdminOrNull())) throw new Error("Not signed in");
        if (!/^imports\//.test(pathname)) throw new Error("Invalid upload path");
        return {
          allowedContentTypes: [
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          ],
          maximumSizeInBytes: 50 * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
