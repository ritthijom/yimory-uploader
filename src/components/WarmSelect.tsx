import { Check, ChevronDown, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface WarmSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  disabled?: boolean;
}

interface WarmSelectProps {
  value: string;
  options: WarmSelectOption[];
  onChange: (value: string) => void;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  compact?: boolean;
}

/**
 * Custom Warm YIMORY / Apple-style Picker replacing browser-native <select>
 * so Android/iOS Dark Mode NEVER renders harsh dark system popups over the warm UI.
 * - Mobile: clean Warm Ivory bottom sheet with drag handle & 48px touch rows
 * - Desktop: crisp pure-white rounded-2xl dropdown popover
 */
export function WarmSelect({
  value,
  options,
  onChange,
  title = 'เลือกรายการ',
  placeholder = 'เลือก...',
  disabled = false,
  className = '',
  compact = false,
}: WarmSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((o) => o.value === value) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node) &&
        window.innerWidth >= 640
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  const handleSelect = (optValue: string) => {
    onChange(optValue);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border border-yimory-border bg-yimory-bg/70 text-left text-yimory-ink transition-all duration-150 hover:border-yimory-coral/50 focus:border-yimory-coral focus:bg-white focus:outline-none focus:ring-2 focus:ring-yimory-coral/20 disabled:cursor-not-allowed disabled:opacity-60 ${
          compact ? 'min-h-[38px] px-3 py-1.5 text-xs sm:text-sm' : 'min-h-[46px] px-3.5 py-2.5 text-sm sm:text-base'
        }`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate font-medium">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 rounded-full bg-yimory-coral-soft px-2 py-0.5 text-xs font-semibold text-yimory-coral tabular-nums">
              {selectedOption.badge}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-yimory-muted transition-transform duration-150 ${
            open ? 'rotate-180 text-yimory-coral' : ''
          }`}
        />
      </button>

      {open && (
        <>
          {/* Mobile: Apple-style Warm Ivory Bottom Sheet */}
          <div
            className="fixed inset-0 z-[70] flex items-end justify-center bg-yimory-ink/40 backdrop-blur-[2px] sm:hidden"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={() => setOpen(false)}
          >
            <div
              className="w-full max-w-lg overflow-hidden rounded-t-[28px] bg-[#FCF9F5] shadow-2xl"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col items-center border-b border-yimory-border/80 bg-white px-5 pb-3 pt-2.5">
                <div className="mb-2.5 h-1.5 w-10 rounded-full bg-yimory-ink/15" />
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-base font-semibold text-yimory-ink">{title}</span>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="ปิด"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-yimory-sand/70 text-yimory-muted hover:text-yimory-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                role="listbox"
                className="max-h-[60vh] space-y-1.5 overflow-y-auto p-3.5"
              >
                {options.map((opt) => {
                  const selected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={opt.disabled}
                      onClick={() => handleSelect(opt.value)}
                      className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition active:scale-[0.985] disabled:opacity-45 ${
                        selected
                          ? 'border-yimory-coral bg-white ring-1 ring-yimory-coral/25 shadow-sm'
                          : 'border-yimory-border/80 bg-white/90 hover:border-yimory-coral/40'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-semibold leading-snug ${
                              selected ? 'text-yimory-coral' : 'text-yimory-ink'
                            }`}
                          >
                            {opt.label}
                          </span>
                          {opt.badge && (
                            <span className="rounded-full bg-yimory-coral-soft px-2 py-0.5 text-xs font-semibold text-yimory-coral tabular-nums">
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        {opt.sublabel && (
                          <div className="mt-0.5 text-xs text-yimory-muted truncate">
                            {opt.sublabel}
                          </div>
                        )}
                      </div>
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
                          selected
                            ? 'bg-yimory-coral text-white'
                            : 'border border-yimory-border bg-yimory-bg'
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Desktop: Clean Warm White Popover */}
          <div
            role="listbox"
            className="hidden sm:block absolute left-0 right-0 top-[calc(100%+6px)] z-[60] max-h-72 min-w-[220px] overflow-y-auto rounded-2xl border border-yimory-border bg-white p-1.5 shadow-[0_14px_34px_rgba(90,64,50,0.14)]"
          >
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={opt.disabled}
                  onClick={() => handleSelect(opt.value)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition disabled:opacity-45 ${
                    selected
                      ? 'bg-yimory-coral-soft/65 font-semibold text-yimory-coral'
                      : 'text-yimory-ink hover:bg-yimory-bg'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate">{opt.label}</span>
                      {opt.badge && (
                        <span className="shrink-0 rounded-full bg-yimory-sand/80 px-2 py-0.5 text-xs font-semibold text-yimory-brown tabular-nums">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    {opt.sublabel && (
                      <div className="text-xs font-normal text-yimory-muted truncate">
                        {opt.sublabel}
                      </div>
                    )}
                  </div>
                  {selected && <Check className="h-4 w-4 shrink-0 text-yimory-coral" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
