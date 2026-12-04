'use client';

import { useState } from 'react';
import { IceCreamCone } from 'lucide-react';

interface BrandLogoProps {
  logoUrl?: string | null;
  alt: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'glass';
}

const SIZE_CLASSES = {
  sm: { box: 'w-8 h-8 rounded-xl', icon: 'w-4 h-4' },
  md: { box: 'w-11 h-11 rounded-2xl', icon: 'w-6 h-6' },
  lg: { box: 'w-12 h-12 rounded-2xl', icon: 'w-7 h-7' },
};

export function BrandLogo({
  logoUrl,
  alt,
  size = 'md',
  variant = 'default',
}: BrandLogoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const dims = SIZE_CLASSES[size];

  const showImage = Boolean(logoUrl && failedUrl !== logoUrl);

  if (showImage && logoUrl) {
    return (
      <div
        className={`${dims.box} overflow-hidden shrink-0 flex items-center justify-center shadow-md ${
          variant === 'glass'
            ? 'bg-white/95 border border-white/30 p-0.5'
            : 'bg-white border border-[#eae0d5] p-0.5'
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={alt}
          onError={() => setFailedUrl(logoUrl)}
          className="w-full h-full object-contain rounded-[inherit]"
        />
      </div>
    );
  }

  return (
    <div
      className={`${dims.box} shrink-0 flex items-center justify-center text-white ${
        variant === 'glass'
          ? 'bg-white/15 backdrop-blur border border-white/20'
          : 'brand-gradient shadow-md'
      }`}
    >
      <IceCreamCone className={dims.icon} />
    </div>
  );
}
