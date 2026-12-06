import { useId } from 'react';

interface AuraLogoProps {
  size?: number;
  className?: string;
}

export function AuraLogo({ size = 36, className = '' }: AuraLogoProps) {
  const uid = useId();
  const g1 = `aura-g1-${uid}`;
  const g2 = `aura-g2-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      aria-label="AURA"
    >
      <rect width="512" height="512" rx="124" fill="#090B10" />
      <rect x="16" y="16" width="480" height="480" rx="108" stroke={`url(#${g1})`} strokeOpacity="0.4" strokeWidth="6" />
      <circle cx="256" cy="256" r="144" stroke={`url(#${g1})`} strokeWidth="26" strokeDasharray="150 34" />
      <circle cx="256" cy="256" r="92" fill={`url(#${g2})`} fillOpacity="0.18" stroke={`url(#${g2})`} strokeWidth="10" />
      <path d="M256 174L284 228L338 256L284 284L256 338L228 284L174 256L228 228L256 174Z" fill={`url(#${g1})`} />
      <defs>
        <linearGradient id={g1} x1="80" y1="80" x2="432" y2="432" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6366F1" />
          <stop offset="0.5" stopColor="#22D3EE" />
          <stop offset="1" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id={g2} x1="164" y1="164" x2="348" y2="348" gradientUnits="userSpaceOnUse">
          <stop stopColor="#22D3EE" />
          <stop offset="1" stopColor="#6366F1" />
        </linearGradient>
      </defs>
    </svg>
  );
}
