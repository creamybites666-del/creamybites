import type { ImageAsset } from '../services/types';
import { cx, imageSrc, imageSrcSet } from '../utils/format';

interface Props {
  image: ImageAsset | null | undefined;
  alt: string;
  sizes: string;
  /** CSS aspect ratio reserved before the image loads (prevents layout shift). */
  aspect?: string;
  className?: string;
  priority?: boolean;
  fallback?: React.ReactNode;
}

export function ResponsiveImage({ image, alt, sizes, aspect = '4 / 3', className, priority = false, fallback }: Props) {
  return (
    <div className={cx('relative overflow-hidden bg-soft-pink', className)} style={{ aspectRatio: aspect }}>
      {image ? (
        <img
          src={imageSrc(image)}
          srcSet={imageSrcSet(image)}
          sizes={sizes}
          width={image.width}
          height={image.height}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : 'auto'}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-3xl" aria-hidden="true">
          {fallback ?? '🧁'}
        </div>
      )}
    </div>
  );
}
