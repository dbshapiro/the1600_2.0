import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // mupdf ships WebAssembly; load it from node_modules at runtime instead of
  // letting the bundler try (and fail) to bundle the .wasm file.
  serverExternalPackages: ["mupdf"],
  experimental: {
    // Server actions default to a 1 MB request body; article saves with long
    // bodies can exceed that.
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
