import { NextResponse } from "next/server";
import { getAdminOrNull } from "@/lib/auth";
import { db } from "@/lib/db";

/** Lightweight status for the review page to poll while a job is processing. */
export async function GET(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  if (!(await getAdminOrNull())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { jobId } = await params;
  const job = await db.importJob.findUnique({
    where: { id: jobId },
    select: {
      status: true,
      error: true,
      updatedAt: true,
      files: { select: { id: true, filename: true, status: true, error: true } },
      _count: { select: { items: true } },
    },
  });
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ status: job.status, error: job.error, files: job.files, items: job._count.items, updatedAt: job.updatedAt });
}
