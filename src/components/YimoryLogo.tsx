interface YimoryLogoProps {
  variant?: 'horizontal' | 'full' | 'icon';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function YimoryLogo({
  variant = 'horizontal',
  size = 'md',
  className = '',
}: YimoryLogoProps) {
  if (variant === 'full') {
    const heightClass =
      size === 'lg' ? 'h-24' : size === 'sm' ? 'h-14' : 'h-20';
    return (
      <img
        src="/logo-full.png"
        alt="yimory. Personalized Gift Studio"
        className={`w-auto object-contain select-none ${heightClass} ${className}`}
      />
    );
  }

  if (variant === 'icon') {
    const iconSize =
      size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-7 w-7' : 'h-10 w-10';
    return (
      <img
        src="/logo-icon.png"
        alt="yimory."
        className={`object-contain select-none ${iconSize} ${className}`}
      />
    );
  }

  const iconHeight =
    size === 'lg' ? 'h-10' : size === 'sm' ? 'h-6' : 'h-8';
  const textSize =
    size === 'lg'
      ? 'text-3xl tracking-tight'
      : size === 'sm'
        ? 'text-lg tracking-tight'
        : 'text-2xl tracking-tight';

  return (
    <span
      className={`inline-flex items-center gap-2 select-none ${className}`}
      aria-label="yimory."
    >
      <img
        src="/logo-icon.png"
        alt=""
        className={`w-auto object-contain ${iconHeight}`}
      />
      <span className={`inline-flex items-baseline font-semibold text-yimory-brown ${textSize}`}>
        <span>yimory</span>
        <span className="text-yimory-sun">.</span>
      </span>
    </span>
  );
}
