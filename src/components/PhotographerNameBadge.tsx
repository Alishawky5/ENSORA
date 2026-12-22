import React from 'react';
import { Lang, PhotographerProfile, PlatformSettings, SubscriptionPackage } from '../types/platform';
import { getNeonStyleVars, hasNeonEffect, isSubscribedPhotographer } from '../lib/permissions';

interface VerifiedCameraIconProps {
  size?: 'sm' | 'md' | 'lg';
  lang?: Lang;
}

/**
 * Custom animated verification camera icon (NOT a static Unicode emoji).
 * Periodically pops and triggers a subtle lens flash glint to denote a verified subscriber.
 */
export const VerifiedCameraIcon: React.FC<VerifiedCameraIconProps> = ({
  size = 'md',
  lang = 'ar',
}) => {
  const dim = size === 'lg' ? 22 : size === 'sm' ? 16 : 19;
  const label =
    lang === 'ar' ? 'مصور موثق (مشترك)' : 'Verified Subscribed Photographer';

  return (
    <span
      className="kadr-cam-badge"
      title={label}
      aria-label={label}
      role="img"
    >
      <svg
        width={dim}
        height={dim}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="kadr-cam-svg drop-shadow-sm"
      >
        {/* Top shutter / viewfinder hump */}
        <path
          d="M8.2 5.2L9.4 3.4C9.7 3 10.1 2.8 10.6 2.8H13.4C13.9 2.8 14.3 3 14.6 3.4L15.8 5.2H8.2Z"
          fill="#F59E0B"
        />
        {/* Camera body */}
        <rect
          x="2.2"
          y="5.2"
          width="19.6"
          height="14.6"
          rx="3.6"
          fill="#18181B"
          stroke="#F59E0B"
          strokeWidth="1.4"
        />
        {/* Grip accent */}
        <rect x="4.2" y="7.4" width="2.4" height="1.6" rx="0.8" fill="#38BDF8" />
        {/* Outer metallic lens ring */}
        <circle
          cx="12"
          cy="12.6"
          r="4.7"
          fill="#09090B"
          stroke="#FBBF24"
          strokeWidth="1.5"
        />
        {/* Inner optical glass */}
        <circle cx="12" cy="12.6" r="2.6" fill="#0EA5E9" className="kadr-cam-lens" />
        {/* Lens specular glint */}
        <circle cx="10.9" cy="11.5" r="0.9" fill="#FFFFFF" opacity="0.9" />
        {/* Periodic animated flash burst star on top-right */}
        <g className="kadr-cam-flash">
          <path
            d="M18.6 2.1L19.2 4.1L21.2 4.7L19.2 5.3L18.6 7.3L18 5.3L16 4.7L18 4.1L18.6 2.1Z"
            fill="#FDE047"
          />
        </g>
      </svg>
    </span>
  );
};

interface PhotographerNameBadgeProps {
  name: string;
  photographer?: Pick<
    PhotographerProfile,
    'currentPackageId' | 'subscriptionEndsAt' | 'nameNeonGlow' | 'neonColor'
  > | null;
  packages: SubscriptionPackage[];
  platformSettings?: PlatformSettings | null;
  lang?: Lang;
  size?: 'sm' | 'md' | 'lg';
  overlayDark?: boolean;
  className?: string;
}

export const PhotographerNameBadge: React.FC<PhotographerNameBadgeProps> = ({
  name,
  photographer,
  packages,
  platformSettings,
  lang = 'ar',
  size = 'md',
  overlayDark = false,
  className = '',
}) => {
  const subscribed = isSubscribedPhotographer(photographer, packages, platformSettings);
  const showNeon = hasNeonEffect(photographer, packages, platformSettings);
  const neonVars = getNeonStyleVars(photographer, packages, platformSettings);

  return (
    <span
      style={neonVars as React.CSSProperties | undefined}
      className={`inline-flex items-center gap-1.5 min-w-0 max-w-full ${
        showNeon ? `kadr-neon-name ${overlayDark ? 'kadr-neon-name-overlay' : ''}` : ''
      } ${className}`}
    >
      <span className="truncate">{name}</span>
      {subscribed && <VerifiedCameraIcon size={size} lang={lang} />}
    </span>
  );
};
