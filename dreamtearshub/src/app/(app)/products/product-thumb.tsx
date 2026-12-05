import { Package } from "lucide-react";

export function ProductThumb({ src, size = 40 }: { src: string | null; size?: number }) {
  if (!src) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center rounded-sm bg-canvas-soft text-faint" style={{ width: size, height: size }}>
        <Package className="size-1/2" strokeWidth={1.6} aria-hidden />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote TikTok CDN images, not worth proxying through next/image
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      className="shrink-0 rounded-sm bg-canvas-soft object-cover"
      style={{ width: size, height: size }}
    />
  );
}
