import { useEffect, useState } from 'react';

interface BottleVisualProps {
  name: string;
  label: string;
  badge: string;
  capColor: string;
  imageUrl?: string | null;
  className?: string;
  compact?: boolean;
  onImageError?: () => void;
}

function isSafeImageSrc(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

export function BottleVisual({
  name,
  label,
  badge,
  capColor,
  imageUrl,
  className = '',
  compact = false,
  onImageError,
}: BottleVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = isSafeImageSrc(imageUrl);
  const safeCap = /^#[0-9a-fA-F]{6}$/.test(capColor) ? capColor : '#143d66';

  useEffect(() => {
    setImgFailed(false);
  }, [safeSrc]);

  if (safeSrc && !imgFailed) {
    return (
      <img
        src={safeSrc}
        alt={`${name} product`}
        referrerPolicy="no-referrer"
        onError={() => {
          setImgFailed(true);
          onImageError?.();
        }}
        className={`h-full w-full object-cover object-center ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex h-full w-full items-center justify-center bg-[#f0f4f8] ${className}`}
      aria-label={`${name} product`}
    >
      <svg
        viewBox="0 0 180 200"
        className={compact ? 'h-10 w-10' : 'h-[86%] w-auto drop-shadow-sm'}
        role="img"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`body-${label.replace(/\W/g, '')}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#dde5ee" />
            <stop offset="32%" stopColor="#ffffff" />
            <stop offset="72%" stopColor="#f5f8fb" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
          <linearGradient id={`cap-${label.replace(/\W/g, '')}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={safeCap} stopOpacity="0.88" />
            <stop offset="35%" stopColor={safeCap} />
            <stop offset="100%" stopColor="#071524" />
          </linearGradient>
        </defs>
        {/* Ground shadow */}
        <ellipse cx="90" cy="184" rx="44" ry="6" fill="#092035" fillOpacity="0.09" />
        {/* Bottle cap */}
        <rect
          x="63"
          y="18"
          width="54"
          height="22"
          rx="6"
          fill={`url(#cap-${label.replace(/\W/g, '')})`}
        />
        <rect x="65" y="38" width="50" height="4" rx="1" fill="#092035" fillOpacity="0.16" />
        {/* Bottle shoulder & body */}
        <path
          d="M66 42 H114 C122 52 130 62 130 82 V168 C130 176 123 181 114 181 H66 C57 181 50 176 50 168 V82 C50 62 58 52 66 42 Z"
          fill={`url(#body-${label.replace(/\W/g, '')})`}
          stroke="#d1dbe6"
          strokeWidth="1.2"
        />
        {/* Accent stripe band */}
        <rect x="50" y="72" width="80" height="9" fill={safeCap} />
        {/* Minimalist label block */}
        {!compact && (
          <g>
            <text
              x="90"
              y="108"
              textAnchor="middle"
              fill="#52687c"
              fontSize="7.5"
              fontWeight="600"
              letterSpacing="1.3"
            >
              RUSHMODA
            </text>
            <text
              x="90"
              y="129"
              textAnchor="middle"
              fill="#092035"
              fontSize="13.5"
              fontWeight="800"
              letterSpacing="0.6"
            >
              {label.slice(0, 10)}
            </text>
            <text
              x="90"
              y="147"
              textAnchor="middle"
              fill="#52687c"
              fontSize="8.5"
              fontWeight="500"
            >
              {badge.slice(0, 16)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
