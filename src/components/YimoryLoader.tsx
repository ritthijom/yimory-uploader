interface YimoryLoaderProps {
  message?: string;
  subMessage?: string;
  compact?: boolean;
}

export function YimoryLoader({
  message = 'กำลังโหลดข้อมูล...',
  subMessage,
  compact = false,
}: YimoryLoaderProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'py-6' : 'min-h-screen px-4'
      }`}
    >
      <div className="relative mb-4 flex items-center justify-center">
        {/* Pulsing warm honey-peach aura */}
        <span
          className={`absolute rounded-full bg-yimory-sun/25 animate-yimory-pulse-ring ${
            compact ? 'h-14 w-14' : 'h-20 w-20'
          }`}
        />
        <span
          className={`relative flex items-center justify-center rounded-2xl bg-white shadow-soft ring-1 ring-yimory-border/70 ${
            compact ? 'h-14 w-14 p-2.5' : 'h-20 w-20 p-3.5'
          }`}
        >
          <img
            src="/logo-icon.png"
            alt="yimory."
            className="h-full w-full object-contain animate-yimory-float"
          />
        </span>
      </div>

      <p className="text-sm font-medium text-yimory-ink">{message}</p>
      {subMessage && (
        <p className="mt-1 text-xs text-yimory-muted">{subMessage}</p>
      )}
      <div className="mt-3 flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 rounded-full bg-yimory-coral animate-bounce [animation-delay:-0.3s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-yimory-sun animate-bounce [animation-delay:-0.15s]" />
        <span className="h-1.5 w-1.5 rounded-full bg-yimory-brown/60 animate-bounce" />
      </div>
    </div>
  );
}
