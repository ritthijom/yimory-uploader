import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ImagePlus,
  Loader2,
  Move,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  clamp,
  getFrameImageStyle,
  type FrameOrientation,
  type FrameTransform,
} from '../lib/frameCrop';
import { LOW_RES_THRESHOLD_PX } from '../lib/imageUtils';
import type { OrderUpload, ProductSlot } from '../types/domain';

interface FrameCropModalProps {
  slot: ProductSlot;
  upload: OrderUpload;
  initialTransform: FrameTransform;
  isDuplicate: boolean;
  canSwap: boolean;
  deleting?: boolean;
  onClose: () => void;
  onSaveTransform: (next: FrameTransform) => void;
  onRequestReplacePhoto: () => void;
  onRequestSwap: () => void;
  onRequestDelete: () => Promise<void>;
}

export function FrameCropModal({
  slot,
  upload,
  initialTransform,
  isDuplicate,
  canSwap,
  deleting = false,
  onClose,
  onSaveTransform,
  onRequestReplacePhoto,
  onRequestSwap,
  onRequestDelete,
}: FrameCropModalProps) {
  const [orientation, setOrientation] = useState<FrameOrientation>(initialTransform.orientation);
  const [zoom, setZoom] = useState<number>(initialTransform.zoom);
  const [panX, setPanX] = useState<number>(initialTransform.panX);
  const [panY, setPanY] = useState<number>(initialTransform.panY);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleting, onClose]);

  const isLowRes = Boolean(
    (upload.width && upload.width < LOW_RES_THRESHOLD_PX) ||
      (upload.height && upload.height < LOW_RES_THRESHOLD_PX),
  );

  const currentTransform: FrameTransform = { orientation, zoom, panX, panY };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startPanX: panX,
      startPanY: panY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxPx = e.clientX - dragStartRef.current.clientX;
    const dyPx = e.clientY - dragStartRef.current.clientY;
    // Scale drag sensitivity smoothly with zoom
    const sensitivity = 100 / Math.max(1, zoom * 0.85);
    const nextX = clamp(dragStartRef.current.startPanX + (dxPx / rect.width) * sensitivity, -50, 50);
    const nextY = clamp(dragStartRef.current.startPanY + (dyPx / rect.height) * sensitivity, -50, 50);
    setPanX(nextX);
    setPanY(nextY);
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const handleReset = () => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
  };

  const handleSave = () => {
    onSaveTransform(currentTransform);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#2C211B]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={deleting ? undefined : onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`จัดภาพ${slot.label_display}`}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#EDE7E0] px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-[#44352D]">
              จัดตำแหน่งภาพ · {slot.label_display}
            </h3>
            <p className="text-xs text-[#7B685E]">
              ลากภาพเพื่อจัดกึ่งกลาง ซูม หรือสลับแนวกรอบ (สัดส่วนพิมพ์จริง 4×6 นิ้ว)
            </p>
          </div>
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            aria-label="ปิดหน้าต่างจัดภาพ"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#7B685E] transition hover:bg-[#FAF8F5] hover:text-[#44352D]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Interactive Print-Boundary Stage */}
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[#FAF8F5] p-4 border border-[#EDE7E0]">
            <div className="rounded-xl bg-white p-3 shadow-[0_12px_30px_rgba(68,53,45,0.14)] ring-1 ring-[#E6DDD1]">
              <div
                ref={stageRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`relative overflow-hidden rounded-[4px] bg-[#F2EDE6] select-none touch-none ${
                  isDragging ? 'cursor-grabbing' : 'cursor-grab'
                } ${
                  orientation === 'landscape'
                    ? 'w-[280px] sm:w-[330px] aspect-[3/2]'
                    : 'w-[200px] sm:w-[230px] aspect-[2/3]'
                }`}
              >
                {upload.thumb_url && (
                  <img
                    src={upload.thumb_url}
                    alt={slot.label_display}
                    draggable={false}
                    style={getFrameImageStyle(currentTransform)}
                    className="h-full w-full pointer-events-none select-none"
                  />
                )}

                {/* Subtle Rule-of-Thirds Print Guide Grid */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                    isDragging ? 'opacity-90' : 'opacity-35'
                  }`}
                >
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/75 shadow-sm" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/75 shadow-sm" />
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/75 shadow-sm" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/75 shadow-sm" />
                </div>

                {/* Drag hint chip */}
                <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                  <Move className="h-3 w-3" />
                  ลากเลื่อนตำแหน่งภาพได้
                </span>
              </div>
            </div>

            <p className="mt-2.5 text-xs text-[#7B685E]">
              ขอบเขตพิมพ์จริง: {orientation === 'landscape' ? 'แนวนอน 6×4 นิ้ว' : 'แนวตั้ง 4×6 นิ้ว'}
              {upload.width && upload.height ? ` • ต้นฉบับ ${upload.width}×${upload.height}px` : ''}
            </p>
          </div>

          {/* Warnings (Low-res / Duplicate — informative, non-blocking) */}
          {(isLowRes || isDuplicate) && (
            <div className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900">
              {isLowRes && (
                <p className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    ภาพนี้ความละเอียดค่อนข้างต่ำ ({upload.width}×{upload.height}px)
                    แนะนำใช้ภาพต้นฉบับที่คมชัดกว่าเพื่อความสวยงามตอนพิมพ์ค่ะ
                  </span>
                </p>
              )}
              {isDuplicate && (
                <p className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>รูปนี้ถูกใช้ซ้ำในกรอบอื่นด้วย (หากตั้งใจใช้รูปเดียวกันสามารถส่งต่อได้ปกติค่ะ)</span>
                </p>
              )}
            </div>
          )}

          {/* Orientation Toggle (44px+ targets) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setOrientation('portrait')}
              aria-pressed={orientation === 'portrait'}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition ${
                orientation === 'portrait'
                  ? 'border-[#B65336] bg-[#FDF1ED] text-[#B65336]'
                  : 'border-[#EDE7E0] bg-white text-[#44352D] hover:bg-[#FAF8F5]'
              }`}
            >
              <RectangleVertical className="h-4 w-4" />
              แนวตั้ง 4×6
            </button>
            <button
              type="button"
              onClick={() => setOrientation('landscape')}
              aria-pressed={orientation === 'landscape'}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition ${
                orientation === 'landscape'
                  ? 'border-[#B65336] bg-[#FDF1ED] text-[#B65336]'
                  : 'border-[#EDE7E0] bg-white text-[#44352D] hover:bg-[#FAF8F5]'
              }`}
            >
              <RectangleHorizontal className="h-4 w-4" />
              แนวนอน 6×4
            </button>
          </div>

          {/* Zoom Slider + Reset */}
          <div className="rounded-2xl border border-[#EDE7E0] bg-[#FAF8F5] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#44352D]">
                ซูมภาพ ({Math.round(zoom * 100)}%)
              </span>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-[#7B685E] hover:bg-white hover:text-[#B65336]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                คืนค่าเดิม
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="ซูมออก"
                onClick={() => setZoom((z) => clamp(Number((z - 0.15).toFixed(2)), 1, 2.5))}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#EDE7E0] bg-white text-[#44352D] active:scale-95"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={1}
                max={2.5}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(clamp(Number(e.target.value), 1, 2.5))}
                aria-label="ระดับการซูมภาพ"
                className="h-2 flex-1 cursor-pointer accent-[#B65336]"
              />
              <button
                type="button"
                aria-label="ซูมเข้า"
                onClick={() => setZoom((z) => clamp(Number((z + 0.15).toFixed(2)), 1, 2.5))}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#EDE7E0] bg-white text-[#44352D] active:scale-95"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Secondary Frame Actions: Replace / Swap / Delete */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestReplacePhoto();
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#EDE7E0] bg-white px-2 text-xs font-semibold text-[#44352D] transition hover:bg-[#FAF8F5] active:scale-95"
            >
              <ImagePlus className="h-4 w-4 text-[#B65336]" />
              เปลี่ยนรูป
            </button>
            <button
              type="button"
              disabled={!canSwap}
              onClick={() => {
                onClose();
                onRequestSwap();
              }}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#EDE7E0] bg-white px-2 text-xs font-semibold text-[#44352D] transition hover:bg-[#FAF8F5] active:scale-95 disabled:opacity-40"
            >
              <ArrowLeftRight className="h-4 w-4 text-[#B65336]" />
              สลับกรอบ
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 active:scale-95"
              >
                <Trash2 className="h-4 w-4" />
                ลบรูปนี้
              </button>
            ) : (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void onRequestDelete()}
                className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-rose-600 px-2 text-xs font-bold text-white transition hover:bg-rose-700 active:scale-95 disabled:opacity-60"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'ยืนยันลบ'}
              </button>
            )}
          </div>
        </div>

        {/* Footer Primary Save Button */}
        <div className="border-t border-[#EDE7E0] bg-white px-5 py-3.5">
          <button
            type="button"
            disabled={deleting}
            onClick={handleSave}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#B65336] px-5 py-3 text-base font-bold text-white shadow-sm transition hover:bg-[#9D442B] active:scale-[0.98]"
          >
            <Check className="h-5 w-5" />
            บันทึกการจัดภาพ
          </button>
        </div>
      </div>
    </div>
  );
}
