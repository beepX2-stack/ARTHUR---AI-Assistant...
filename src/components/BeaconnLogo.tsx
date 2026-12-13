import React from 'react';

interface BeaconnLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export function BeaconnLogo({ size = 'md', showWordmark = true }: BeaconnLogoProps) {
  const iconDim = size === 'sm' ? 24 : size === 'lg' ? 40 : 28;
  const textClass =
    size === 'sm'
      ? 'text-xs sm:text-sm leading-tight'
      : size === 'lg'
        ? 'text-lg sm:text-xl leading-snug'
        : 'text-sm leading-tight';

  return (
    <div className="inline-flex items-center gap-2.5 select-none min-w-0">
      <svg
        width={iconDim}
        height={iconDim}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Geometric hexagonal interlocking knot brand mark */}
        <path
          d="M32 6L53.5 18.4V31.2L44.2 25.8V19.6L32 12.6L19.8 19.6V30.4L10.5 25V18.4L32 6Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinejoin="round"
          className="text-white"
        />
        <path
          d="M53.5 32.8V45.6L32 58L21.5 51.9L30.8 46.5L32 47.2L44.2 40.2V27.4L53.5 32.8Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinejoin="round"
          className="text-indigo-200"
        />
        <path
          d="M10.5 28.4L19.8 33.8V44.4L30.2 50.4L20.9 55.8L10.5 49.8V28.4Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinejoin="round"
          className="text-indigo-400"
        />
      </svg>
      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight text-white inline-flex items-start ${textClass}`}
        >
          <span>Arthur-Personal AI Assistant</span>
          <svg
            width={size === 'lg' ? 14 : 11}
            height={size === 'lg' ? 14 : 11}
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="ml-1 mt-0.5 shrink-0 text-indigo-400"
          >
            <path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2Z" fill="currentColor" />
          </svg>
        </span>
      )}
    </div>
  );
}
