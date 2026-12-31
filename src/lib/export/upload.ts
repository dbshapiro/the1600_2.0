import "server-only";
import { randomUUID } from "crypto";
import { appendFile, mkdir, readdir, rm, stat, writeFile } from "fs/promises";
import os from "os";
import path from "path";

/**
 * Backups on their way in. The browser sends them in small pieces because one
 * huge request would hit size limits (Next.js's, and those of whatever web
 * server the school puts in front). Pieces are joined in the temp folder.
 */
const FOLDER = path.join(os.tmpdir(), "the1600-backup-uploads");
const MAX_BYTES = 5 * 1024 ** 3;
const DAY = 24 * 60 * 60 * 1000;

/** The file for an upload id. Ids are checked because they become file names. */
export function uploadPath(id: string): string | null {
  return /^[0-9a-f-]{36}\.(zip|json)$/.test(id) ? path.join(FOLDER, id) : null;
}

export async function startUpload(filename: string): Promise<string> {
  await mkdir(FOLDER, { recursive: true });
  // Clear out uploads someone started and walked away from.
  for (const f of await readdir(FOLDER)) {
    const old = path.join(FOLDER, f);
    if (Date.now() - ((await stat(old).catch(() => null))?.mtimeMs ?? 0) > DAY) await rm(old, { force: true });
  }
  const id = `${randomUUID()}.${/\.json$/i.test(filename) ? "json" : "zip"}`;
  await writeFile(path.join(FOLDER, id), "");
  return id;
}

/** Add the next piece. `offset` is where it belongs, so a piece can't be lost or added twice unnoticed. */
export async function addPiece(id: string, offset: number, data: Uint8Array) {
  const file = uploadPath(id);
  const size = file && (await stat(file).catch(() => null))?.size;
  if (!file || size === null || size === undefined) throw new Error("The upload expired. Please start again.");
  if (size !== offset) throw new Error("Part of the upload got lost. Please start again.");
  if (size + data.length > MAX_BYTES) throw new Error("That file is larger than 5 GB. Ask whoever runs the server to restore it with the command in docs/MAINTAINING.md.");
  await appendFile(file, data);
}

export async function discardUpload(id: string) {
  const file = uploadPath(id);
  if (file) await rm(file, { force: true });
}
