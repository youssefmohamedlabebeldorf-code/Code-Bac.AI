import React from 'react';
import { useApp } from '../context/AppContext.tsx';

interface ThemeToggleProps {
  showLabel?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ showLabel = false }) => {
  const { theme, toggleTheme, lang } = useApp();
  const isDark = theme === 'dark';

  const labelText = isDark
    ? lang === 'ar'
      ? 'الوضع الليلي'
      : 'Night Mode'
    : lang === 'ar'
    ? 'الوضع الشمسي'
    : 'Sun Mode';

  const actionLabel = isDark
    ? lang === 'ar'
      ? 'التبديل إلى الوضع الشمسي'
      : 'Switch to Sun Mode'
    : lang === 'ar'
    ? 'التبديل إلى الوضع الليلي'
    : 'Switch to Night Mode';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={actionLabel}
      title={actionLabel}
      onClick={toggleTheme}
      className={`group inline-flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-full cursor-pointer shrink-0 ${
        showLabel ? 'py-1' : ''
      }`}
    >
      <span
        dir="ltr"
        className={`relative inline-flex items-center w-[66px] h-9 rounded-full p-1 border transition-colors duration-300 overflow-hidden shrink-0 ${
          isDark
            ? 'bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-800 border-indigo-400/40 shadow-[inset_0_1px_4px_rgba(0,0,0,0.6)]'
            : 'bg-gradient-to-r from-sky-400 via-sky-300 to-amber-100 border-sky-300 shadow-[inset_0_1px_3px_rgba(14,116,144,0.2)]'
        }`}
      >
        {/* Night Sky Stars (Visible in Dark Mode) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 32 24"
          className={`absolute left-1.5 top-1.5 w-7 h-5 pointer-events-none transition-all duration-300 ${
            isDark ? 'opacity-100 scale-100' : 'opacity-0 scale-75'
          }`}
        >
          <path
            d="M8 4 L9 7 L12 8 L9 9 L8 12 L7 9 L4 8 L7 7 Z"
            fill="#FDE68A"
            className="theme-star-twinkle"
          />
          <path
            d="M20 12 L20.7 14 L22.7 14.7 L20.7 15.4 L20 17.4 L19.3 15.4 L17.3 14.7 L19.3 14 Z"
            fill="#E0E7FF"
          />
          <circle cx="15" cy="6" r="1" fill="#C7D2FE" />
          <circle cx="7" cy="18" r="0.9" fill="#93C5FD" />
        </svg>

        {/* Sunny Sky Clouds (Visible in Light Mode) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 34 24"
          className={`absolute right-1.5 bottom-1 w-8 h-5 pointer-events-none transition-all duration-300 ${
            isDark ? 'opacity-0 translate-y-1' : 'opacity-95 translate-y-0'
          }`}
        >
          <path
            d="M8 19 H26 C28.5 19 30 17.3 30 15.2 C30 13.3 28.6 11.8 26.8 11.6 C26.2 8.9 23.8 7 21 7 C18.8 7 16.9 8.2 15.9 10 C15.2 9.7 14.5 9.5 13.7 9.5 C11.1 9.5 9 11.6 9 14.2 C7.2 14.5 6 15.9 6 17.4 C6 18.3 6.9 19 8 19 Z"
            fill="#FFFFFF"
            fillOpacity="0.9"
          />
          <circle cx="24" cy="5.5" r="1.4" fill="#FEF3C7" fillOpacity="0.85" />
        </svg>

        {/* Sliding Celestial Orb (Golden Sun <-> Crescent Moon) */}
        <span
          className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            isDark
              ? 'translate-x-[30px] bg-gradient-to-br from-slate-50 via-slate-200 to-indigo-200 shadow-[0_0_12px_rgba(199,210,254,0.65)]'
              : 'translate-x-0 bg-gradient-to-br from-amber-200 via-amber-400 to-orange-500 shadow-[0_0_12px_rgba(251,191,36,0.8)]'
          }`}
        >
          {isDark ? (
            /* Crescent Moon & Craters SVG */
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-indigo-950" aria-hidden="true">
              <path
                d="M15.5 4.2A7.8 7.8 0 1 0 20 15.7 6.3 6.3 0 0 1 15.5 4.2Z"
                fill="currentColor"
                fillOpacity="0.22"
              />
              <circle cx="9.5" cy="9.5" r="1.4" fill="#94A3B8" fillOpacity="0.55" />
              <circle cx="13.5" cy="14" r="1.1" fill="#94A3B8" fillOpacity="0.5" />
              <circle cx="8.5" cy="15" r="0.8" fill="#94A3B8" fillOpacity="0.45" />
            </svg>
          ) : (
            /* Radiant Sun SVG */
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-amber-50 group-hover:rotate-45 transition-transform duration-500" aria-hidden="true">
              <circle cx="12" cy="12" r="4.2" fill="currentColor" fillOpacity="0.95" />
              <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <line x1="12" y1="2.5" x2="12" y2="4.8" />
                <line x1="12" y1="19.2" x2="12" y2="21.5" />
                <line x1="2.5" y1="12" x2="4.8" y2="12" />
                <line x1="19.2" y1="12" x2="21.5" y2="12" />
                <line x1="5.3" y1="5.3" x2="6.9" y2="6.9" />
                <line x1="17.1" y1="17.1" x2="18.7" y2="18.7" />
                <line x1="18.7" y1="5.3" x2="17.1" y2="6.9" />
                <line x1="6.9" y1="17.1" x2="5.3" y2="18.7" />
              </g>
            </svg>
          )}
        </span>
      </span>

      {showLabel && (
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
          {labelText}
        </span>
      )}
    </button>
  );
};
