import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext.tsx';

interface BrandLogoProps {
  size?: number;
  logoOverride?: string;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 28, logoOverride, className = '' }) => {
  const { platformSettings } = useApp();
  const logoSrc = logoOverride !== undefined ? logoOverride : platformSettings.platform_logo;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoSrc]);

  if (logoSrc && !imgFailed) {
    return (
      <img
        src={logoSrc}
        alt={platformSettings.platform_name_en || 'Platform Logo'}
        width={size}
        height={size}
        onError={() => setImgFailed(true)}
        style={{ width: size, height: size }}
        className={`rounded-lg object-cover shrink-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 ${className}`}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect width="28" height="28" rx="7" className="fill-blue-600" />
      <path
        d="M11 9.5L7 14L11 18.5M17 9.5L21 14L17 18.5M15.2 8.5L12.8 19.5"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
