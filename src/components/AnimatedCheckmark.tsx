interface AnimatedCheckmarkProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function AnimatedCheckmark({
  size = 'md',
  className = '',
}: AnimatedCheckmarkProps) {
  const dim =
    size === 'lg' ? 'h-14 w-14' : size === 'sm' ? 'h-7 w-7' : 'h-10 w-10';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-4 ring-emerald-100/70 animate-yimory-pop ${dim} ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 52 52" className="h-3/4 w-3/4 fill-none">
        <circle
          cx="26"
          cy="26"
          r="23"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray="150"
          strokeDashoffset="150"
          className="animate-yimory-check-circle"
        />
        <path
          d="M16 27.2l6.8 6.8L37 19.5"
          stroke="currentColor"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="48"
          strokeDashoffset="48"
          className="animate-yimory-check-mark"
        />
      </svg>
    </span>
  );
}
