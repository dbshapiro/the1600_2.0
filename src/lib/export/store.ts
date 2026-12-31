import "server-only";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { put } from "@vercel/blob";
import { uploadDir } from "@/lib/storage";
import { inside, type StoreUpload } from "./restore";

/** Files keep their old names, so restoring twice doesn't make second copies. */
export const storeRestoredFile: StoreUpload = async (file, data) => {
  const key = file.replace(/^uploads\//, "");
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return (await put(key, Buffer.from(data), { access: "public", allowOverwrite: true })).url;
  }
  const dest = inside(uploadDir(), key);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeFile(dest, data, { flag: "wx" }).catch((e) => {
    if (e.code !== "EEXIST") throw e; // already there: leave it alone
  });
  return "/uploads/" + key.split("/").map(encodeURIComponent).join("/");
};
