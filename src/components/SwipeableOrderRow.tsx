import { Check, Link2, Pencil } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

const ACTION_WIDTH = 152; // 2 buttons x 76px
const SNAP_THRESHOLD = 52;

interface SwipeableOrderRowProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  hasLink: boolean;
  isCopied: boolean;
  onTapRow: () => void;
  onCopyLink: () => void;
  onEdit: () => void;
  onLongPressStart?: (e: React.PointerEvent) => void;
  onLongPressMove?: (e: React.PointerEvent) => void;
  onLongPressCancel?: () => void;
  isLongPressing?: boolean;
  rowClassName?: string;
  children: ReactNode;
}

export function SwipeableOrderRow({
  isOpen,
  onOpenChange,
  hasLink,
  isCopied,
  onTapRow,
  onCopyLink,
  onEdit,
  onLongPressStart,
  onLongPressMove,
  onLongPressCancel,
  isLongPressing = false,
  rowClassName = '',
  children,
}: SwipeableOrderRowProps) {
  const [dragOffset, setDragOffset] = useState<number>(isOpen ? -ACTION_WIDTH : 0);
  const [dragging, setDragging] = useState(false);

  const startXRef = useRef<number>(0);
  const startYRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);
  const baseOffsetRef = useRef<number>(0);
  const axisRef = useRef<'horizontal' | 'vertical' | null>(null);
  const movedHorizontallyRef = useRef<boolean>(false);

  // Sync external open/close (e.g. when another row opens)
  useEffect(() => {
    if (!dragging) {
      setDragOffset(isOpen ? -ACTION_WIDTH : 0);
    }
  }, [isOpen, dragging]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    startXRef.current = t.clientX;
    startYRef.current = t.clientY;
    startTimeRef.current = Date.now();
    baseOffsetRef.current = isOpen ? -ACTION_WIDTH : 0;
    axisRef.current = null;
    movedHorizontallyRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - startXRef.current;
    const dy = t.clientY - startYRef.current;

    if (axisRef.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.1) {
        axisRef.current = 'vertical';
        onLongPressCancel?.();
        return;
      }
      axisRef.current = 'horizontal';
      movedHorizontallyRef.current = true;
      setDragging(true);
      onLongPressCancel?.();
    }

    if (axisRef.current !== 'horizontal') return;

    const rawNext = baseOffsetRef.current + dx;
    let clamped = rawNext;
    if (rawNext > 0) {
      clamped = rawNext * 0.18; // gentle right resistance
    } else if (rawNext < -ACTION_WIDTH) {
      clamped = -ACTION_WIDTH + (rawNext + ACTION_WIDTH) * 0.25; // gentle left rubber-band
    }
    setDragOffset(clamped);
  };

  const handleTouchEnd = () => {
    if (axisRef.current !== 'horizontal') {
      axisRef.current = null;
      return;
    }
    const elapsed = Math.max(1, Date.now() - startTimeRef.current);
    const delta = dragOffset - baseOffsetRef.current;
    const velocity = delta / elapsed; // px per ms (negative = flick left)

    let shouldOpen: boolean;
    if (velocity < -0.35) {
      shouldOpen = true;
    } else if (velocity > 0.35) {
      shouldOpen = false;
    } else {
      shouldOpen = dragOffset <= -SNAP_THRESHOLD;
    }

    setDragging(false);
    setDragOffset(shouldOpen ? -ACTION_WIDTH : 0);
    onOpenChange(shouldOpen);
    axisRef.current = null;
  };

  const handleClickForeground = () => {
    if (movedHorizontallyRef.current) {
      movedHorizontallyRef.current = false;
      return;
    }
    if (isOpen) {
      onOpenChange(false);
      return;
    }
    onTapRow();
  };

  return (
    <div className="relative overflow-hidden bg-white">
      {/* Right-aligned Revealed Action Tray (152px total: Send Link + Edit) */}
      <div
        className="absolute inset-y-0 right-0 flex items-stretch"
        style={{ width: `${ACTION_WIDTH}px` }}
        aria-hidden={!isOpen}
      >
        <button
          type="button"
          disabled={!hasLink}
          onClick={(e) => {
            e.stopPropagation();
            onCopyLink();
          }}
          className={`flex w-1/2 flex-col items-center justify-center gap-1 px-1 text-[11px] font-bold text-white transition active:brightness-95 disabled:bg-[#C9C4BE] disabled:text-white/80 ${
            isCopied ? 'bg-[#1E7E52]' : 'bg-[#C65137]'
          }`}
        >
          {isCopied ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
          <span>{isCopied ? 'คัดลอกแล้ว' : 'ส่งลิงก์'}</span>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenChange(false);
            onEdit();
          }}
          className="flex w-1/2 flex-col items-center justify-center gap-1 bg-[#302D2B] px-1 text-[11px] font-bold text-white transition active:brightness-90"
        >
          <Pencil className="h-4 w-4" />
          <span>แก้ไข</span>
        </button>
      </div>

      {/* Foreground Swipeable Row */}
      <div
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleClickForeground();
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onPointerDown={onLongPressStart}
        onPointerMove={onLongPressMove}
        onPointerUp={onLongPressCancel}
        onPointerCancel={onLongPressCancel}
        onPointerLeave={onLongPressCancel}
        onContextMenu={(e) => {
          if (isLongPressing || movedHorizontallyRef.current) {
            e.preventDefault();
          }
        }}
        onClick={handleClickForeground}
        style={{
          transform: `translate3d(${dragOffset}px, 0, 0)`,
        }}
        className={`relative z-10 flex w-full cursor-pointer select-none touch-pan-y items-center gap-3 px-4 text-left ${
          dragging ? '' : 'transition-transform duration-200 ease-out'
        } ${rowClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
