import React from 'react';
import { GENERATED_ASSETS } from '../lib/i18n';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'sm',
  showTagline = false,
  className = '',
}) => {
  const boxSize =
    size === 'lg' ? 'w-14 h-14 rounded-2xl' : size === 'md' ? 'w-11 h-11 rounded-xl' : 'w-9 h-9 rounded-xl';
  const titleSize =
    size === 'lg' ? 'text-2xl sm:text-3xl' : size === 'md' ? 'text-xl' : 'text-lg';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none group ${className}`}>
      <span
        className={`linsora-logo-frame ${boxSize} shrink-0 border border-amber-400/70 bg-white flex items-center justify-center transition-transform duration-300 group-hover:scale-105 group-hover:rotate-2`}
      >
        <img
          src={GENERATED_ASSETS.brandLogo}
          alt="LINSORA"
          className="w-full h-full object-cover object-center scale-110"
        />
        <span className="linsora-logo-shimmer" aria-hidden="true" />
      </span>

      <span className="flex flex-col leading-none text-start">
        <span
          className={`${titleSize} font-display font-bold tracking-[0.18em] text-zinc-900 dark:text-zinc-50 uppercase`}
        >
          LINSORA
        </span>
        {showTagline && (
          <span className="text-[9px] tracking-[0.22em] text-amber-700 dark:text-amber-400 font-semibold mt-1 uppercase">
            PHOTOGRAPHERS · PHOTOSHOOTS · CREATORS
          </span>
        )}
      </span>
    </span>
  );
};
