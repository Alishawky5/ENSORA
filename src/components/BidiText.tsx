import React from 'react';

interface BidiTextProps {
  children: React.ReactNode;
  className?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
}

export const BidiText: React.FC<BidiTextProps> = ({
  children,
  className = '',
  dir = 'ltr',
}) => {
  return (
    <bdi dir={dir} className={`inline-block [unicode-bidi:isolate] ${className}`}>
      {children}
    </bdi>
  );
};

export function formatBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 10) return '9+';
  return String(Math.floor(count));
}
