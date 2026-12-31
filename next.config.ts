import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets a production build run next to `next dev` without both writing to .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // mupdf ships WebAssembly; load it from node_modules at runtime instead of
  // letting the bundler try (and fail) to bundle the .wasm file.
  // tesseract.js (OCR) runs in worker threads that load their own files from
  // node_modules, and its language data is found relative to its package
  // folder, so none of them may be bundled either.
  serverExternalPackages: ["mupdf", "tesseract.js", "tesseract.js-core", "@tesseract.js-data/eng"],
  // Copied into every export zip, so hosts that only ship traced files need them too.
  outputFileTracingIncludes: { "/api/admin/export": ["./scripts/rebuild_website.py", "./docs/ARCHIVE-FORMAT.md"] },
  async headers() {
    // Font files are named after their contents, so browsers may keep them for good.
    return [{ source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }];
  },
  experimental: {
    // Server actions default to a 1 MB request body; article saves with long
    // bodies can exceed that.
    serverActions: { bodySizeLimit: "10mb" },
    // Requests that pass through middleware are buffered and cut off at 10 MB
    // by default, which breaks local uploads of full-edition PDFs (~15 MB) to
    // /api/admin/import. (On Vercel, big files go straight to Blob instead.)
    middlewareClientMaxBodySize: "60mb",
  },
};

export default nextConfig;
