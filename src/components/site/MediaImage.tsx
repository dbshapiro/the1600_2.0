export type MediaLike = { url: string; width?: number | null; height?: number | null; alt?: string };

/**
 * Plain <img> with intrinsic width/height so the browser reserves space before
 * the image loads (no layout shift). We avoid next/image so uploads from
 * /uploads or any Vercel Blob host work without remotePatterns config.
 */
export function MediaImage({
  media,
  alt,
  className = "",
  sizes,
  priority = false,
}: {
  media: MediaLike;
  alt?: string;
  className?: string;
  sizes?: string;
  priority?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={media.url}
      alt={alt ?? media.alt ?? ""}
      width={media.width ?? undefined}
      height={media.height ?? undefined}
      sizes={sizes}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      className={className}
    />
  );
}
