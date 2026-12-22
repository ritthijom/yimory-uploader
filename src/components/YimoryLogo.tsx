interface YimoryLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function YimoryLogo({ size = 'md', className = '' }: YimoryLogoProps) {
  const sizeClass =
    size === 'lg'
      ? 'text-3xl tracking-tight'
      : size === 'sm'
        ? 'text-lg tracking-tight'
        : 'text-2xl tracking-tight';

  return (
    <span
      className={`inline-flex items-baseline font-light text-yimory-ink select-none ${sizeClass} ${className}`}
      aria-label="yimory."
    >
      <span>yimory</span>
      <span className="text-yimory-coral font-semibold">.</span>
    </span>
  );
}
