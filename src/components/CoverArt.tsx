import { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface CoverArtProps {
  src?: string;
  alt: string;
  className?: string;
}

export function CoverArt({ src, alt, className = '' }: CoverArtProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#18181B] via-[#111114] to-[#09090B] text-[#E5A93C]/70 p-4 text-center select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <Disc3 className="w-8 h-8 mb-2 opacity-60" strokeWidth={1.5} />
        <span className="text-xs text-[#A1A1AA] line-clamp-2 max-w-[140px]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
