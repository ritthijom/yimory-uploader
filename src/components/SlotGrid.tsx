import { AlertTriangle, ArrowLeftRight, ImagePlus } from 'lucide-react';
import { resolveClockLayerColors } from '../lib/clockPalettes';
import { LOW_RES_THRESHOLD_PX } from '../lib/imageUtils';
import { getResolvedSlotLabel } from '../lib/slotLabels';
import type { OrderUpload, Product, ProductSlot } from '../types/domain';

interface SlotGridProps {
  product: Product;
  slots: ProductSlot[];
  uploadsBySlotId: Map<string, OrderUpload>;
  duplicateHashes: Set<string>;
  fieldValues: Record<string, string>;
  selectedVariant: Record<string, string>;
  readOnly: boolean;
  swapSourceSlotId: string | null;
  onSelectSlot: (slot: ProductSlot) => void;
}

const SOFT_BG_TONE_HEX: Record<string, string> = {
  warm_white: '#FDFCFA',
  soft_beige: '#F6EFE6',
  blush_pink: '#FCF0F0',
  baby_blue: '#EEF5FA',
  sage_mint: '#EFF6F0',
  soft_lavender: '#F5F1FA',
};

export function SlotGrid({
  product,
  slots,
  uploadsBySlotId,
  duplicateHashes,
  fieldValues,
  selectedVariant,
  readOnly,
  swapSourceSlotId,
  onSelectSlot,
}: SlotGridProps) {
  const cols = product.layout_config?.cols ?? 1;
  const rows = product.layout_config?.rows ?? 1;
  const isClockRing = product.layout_type === 'clock_ring';
  const isSingleCanvas =
    !isClockRing && (product.layout_type === 'single_canvas' || (cols === 1 && rows === 1));

  const frameColorKey = selectedVariant?.frame_color ?? 'white';
  const frameColorOpt = product.variants
    ?.find((v) => v.key === 'frame_color')
    ?.options.find((o) => o.value === frameColorKey);
  const customFrameHex = frameColorOpt?.colorHex;
  const isWoodFrame = frameColorKey === 'natural_wood';

  const bgToneKey = selectedVariant?.bg_tone || fieldValues?.bg_tone || 'warm_white';
  const bgToneOpt = product.variants
    ?.find((v) => v.key === 'bg_tone')
    ?.options.find((o) => o.value === bgToneKey);
  const innerBgColor = bgToneOpt?.colorHex ?? SOFT_BG_TONE_HEX[bgToneKey] ?? '#FDFCFA';

  const brandCaption = product.layout_config?.brandCaption ?? 'Y I M O R Y';
  const headerFieldKey = product.layout_config?.centerHeaderField;
  const decorationFieldKey = product.layout_config?.centerHeaderDecorationField;
  const footerTitleKey = product.layout_config?.centerFooterTitleField;
  const footerQuoteKey = product.layout_config?.centerFooterQuoteField;
  const footerDateKey = product.layout_config?.centerFooterDateField;

  const headerText = headerFieldKey ? (fieldValues[headerFieldKey] ?? '').trim() : '';
  const rawDecoration = decorationFieldKey ? fieldValues[decorationFieldKey] : 'none';
  const decorationSymbol =
    !rawDecoration || rawDecoration === 'none'
      ? ''
      : rawDecoration === 'heart'
        ? '♡'
        : rawDecoration;
  const footerTitle = footerTitleKey ? (fieldValues[footerTitleKey] ?? '').trim() : '';
  const footerQuote = footerQuoteKey ? (fieldValues[footerQuoteKey] ?? '').trim() : '';
  const footerDate = footerDateKey ? (fieldValues[footerDateKey] ?? '').trim() : '';

  const formattedHeader = headerText
    ? decorationSymbol
      ? `${decorationSymbol} ${headerText} ${decorationSymbol}`
      : headerText
    : '';

  const outerFrameClass = customFrameHex
    ? 'ring-1 ring-black/15'
    : isWoodFrame
      ? 'bg-[#D8BE9E] ring-1 ring-[#C2A47E]'
      : 'bg-white ring-1 ring-yimory-border';

  // =========================================================================
  // Layout 1: Clock Ring (กรอบรูปนาฬิกา 12 เดือน — พื้นหลัง 2 Layer + 12 ช่องวงกลม)
  // =========================================================================
  if (isClockRing) {
    const clockColors = resolveClockLayerColors(selectedVariant);
    return (
      <div
        className={`mx-auto w-full max-w-lg rounded-2xl p-3.5 sm:p-5 transition-colors shadow-frame ${outerFrameClass}`}
        style={customFrameHex ? { backgroundColor: customFrameHex } : undefined}
      >
        <div
          className="flex flex-col items-center justify-between rounded-xl px-4 py-6 sm:px-7 sm:py-8 shadow-inner transition-colors duration-300"
          style={{ backgroundColor: clockColors.outerHex }}
        >
          {/* Top Header */}
          <div className="w-full text-center">
            <p className="text-[10px] sm:text-xs font-medium tracking-[0.35em] text-yimory-muted/90">
              {brandCaption}
            </p>
            <p className="mt-1.5 truncate text-2xl sm:text-3xl font-semibold tracking-tight text-yimory-ink">
              {formattedHeader || (
                <span className="font-normal text-yimory-muted/50">ชื่อน้อง</span>
              )}
            </p>
            {footerTitleKey && (
              <p className="mt-1 truncate text-[11px] sm:text-xs font-medium uppercase tracking-[0.22em] text-yimory-muted">
                {footerTitle || 'MY FIRST YEAR'}
              </p>
            )}
          </div>

          {/* Clock Dial with Layer 2 Inner Circle + 12 Circular Photo Slots */}
          <div className="relative my-5 aspect-square w-full max-w-[380px]">
            {/* Layer 2: วงกลมหน้าปัดด้านใน (เปลี่ยนสีอิสระจาก Layer 1) */}
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 h-[72%] w-[72%] -translate-x-1/2 -translate-y-1/2 rounded-full shadow-inner ring-1 ring-black/5 transition-colors duration-300"
              style={{ backgroundColor: clockColors.innerHex }}
              aria-hidden="true"
            />
            {/* Minimal Clock Hands (SVG in center) */}
            <svg
              viewBox="0 0 200 200"
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              {/* Hour hand pointing ~10 o'clock */}
              <line
                x1="100"
                y1="100"
                x2="72"
                y2="78"
                stroke="#5A4032"
                strokeWidth="3.6"
                strokeLinecap="round"
              />
              {/* Minute hand pointing ~2 o'clock */}
              <line
                x1="100"
                y1="100"
                x2="136"
                y2="77"
                stroke="#5A4032"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              {/* Center pin */}
              <circle cx="100" cy="100" r="4.5" fill="#B5936B" />
            </svg>

            {slots.map((slot, index) => {
              const clockPos = slot.grid_area?.clockPosition ?? (slot.sort_order || index + 1);
              const angleDeg = (clockPos % 12) * 30 - 90;
              const angleRad = (angleDeg * Math.PI) / 180;

              // ตำแหน่งวงกลมรูปภาพ (รัศมี 40.5%) และตัวเลขบอกเดือนด้านใน (รัศมี 25%)
              const photoX = 50 + 40.5 * Math.cos(angleRad);
              const photoY = 50 + 40.5 * Math.sin(angleRad);
              const numX = 50 + 25.5 * Math.cos(angleRad);
              const numY = 50 + 25.5 * Math.sin(angleRad);

              const upload = uploadsBySlotId.get(slot.id);
              const isLowRes = Boolean(
                upload &&
                  ((upload.width && upload.width < LOW_RES_THRESHOLD_PX) ||
                    (upload.height && upload.height < LOW_RES_THRESHOLD_PX)),
              );
              const isDuplicate = Boolean(upload && duplicateHashes.has(upload.file_hash));
              const hasWarning = isLowRes || isDuplicate;
              const isSwapSource = swapSourceSlotId === slot.id;
              const isSwapTargetCandidate = Boolean(
                swapSourceSlotId && swapSourceSlotId !== slot.id,
              );

              const resolvedLabel = getResolvedSlotLabel(slot, fieldValues);

              return (
                <div key={slot.id}>
                  {/* ตัวเลขหน้าปัดด้านใน (01..12 หรือข้อความที่ลูกค้าแก้ไข) */}
                  <span
                    style={{ left: `${numX}%`, top: `${numY}%` }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-[10px] sm:text-xs font-medium tracking-wider text-yimory-muted"
                  >
                    {resolvedLabel}
                  </span>

                  {/* ปุ่มวงกลมอัปโหลดรูปแต่ละชั่วโมง */}
                  <button
                    type="button"
                    onClick={() => onSelectSlot(slot)}
                    style={{ left: `${photoX}%`, top: `${photoY}%` }}
                    title={`ช่อง ${resolvedLabel}`}
                    className={`group absolute flex h-[17.5%] w-[17.5%] -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden rounded-full border-2 transition-all duration-200 ease-out hover:z-10 hover:scale-110 active:scale-95 focus:outline-none ${
                      isSwapSource
                        ? 'z-10 border-yimory-coral ring-4 ring-yimory-coral/35 bg-yimory-coral-soft'
                        : isSwapTargetCandidate
                          ? 'border-dashed border-yimory-coral bg-yimory-coral-soft/40'
                          : upload
                            ? 'border-white bg-white shadow-md hover:border-yimory-coral'
                            : 'border-dashed border-yimory-border bg-white/90 hover:border-yimory-coral hover:bg-yimory-coral-soft/35'
                    }`}
                  >
                    {upload?.thumb_url ? (
                      <img
                        src={upload.thumb_url}
                        alt={slot.label_display}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-yimory-muted/80">
                        <ImagePlus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                      </div>
                    )}

                    {hasWarning && (
                      <span
                        title={[
                          isLowRes ? 'ภาพความละเอียดต่ำกว่า 800px' : '',
                          isDuplicate ? 'พบภาพซ้ำกับช่องอื่นในออเดอร์นี้' : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                        className="absolute bottom-0 right-0 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-sm"
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                      </span>
                    )}

                    {isSwapSource && (
                      <span className="absolute inset-0 flex items-center justify-center bg-yimory-coral/35 text-white">
                        <ArrowLeftRight className="h-4 w-4" />
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Bottom Footer Quote & Date */}
          <div className="w-full text-center">
            {footerQuoteKey && (
              <p className="truncate text-sm sm:text-base italic text-yimory-ink/90">
                {footerQuote || 'Every moment, a little more love.'}
              </p>
            )}
            {footerDateKey && (
              <p className="mt-1 truncate text-xs sm:text-sm tracking-[0.2em] text-yimory-muted">
                {footerDate || 'DD MMM YYYY'}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Layout 2: Grid Ring / Single Canvas (frame-12m, frame-pet-1slot, ฯลฯ)
  // =========================================================================
  return (
    <div
      className={`mx-auto w-full rounded-2xl p-3 sm:p-5 transition-colors shadow-frame ${
        isSingleCanvas ? 'max-w-sm' : 'max-w-xl'
      } ${outerFrameClass}`}
      style={customFrameHex ? { backgroundColor: customFrameHex } : undefined}
    >
      <div
        className="rounded-xl p-2.5 sm:p-4 shadow-inner transition-colors duration-300"
        style={{ backgroundColor: innerBgColor }}
      >
        <div
          className="grid gap-1.5 sm:gap-2.5"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          }}
        >
          {slots.map((slot) => {
            const upload = uploadsBySlotId.get(slot.id);
            const isCenterHero =
              slot.grid_area &&
              (slot.grid_area.rowEnd - slot.grid_area.rowStart > 1 ||
                slot.grid_area.colEnd - slot.grid_area.colStart > 1);

            const isLowRes = Boolean(
              upload &&
                ((upload.width && upload.width < LOW_RES_THRESHOLD_PX) ||
                  (upload.height && upload.height < LOW_RES_THRESHOLD_PX)),
            );
            const isDuplicate = Boolean(upload && duplicateHashes.has(upload.file_hash));
            const hasWarning = isLowRes || isDuplicate;
            const isSwapSource = swapSourceSlotId === slot.id;
            const isSwapTargetCandidate = Boolean(swapSourceSlotId && swapSourceSlotId !== slot.id);

            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => onSelectSlot(slot)}
                style={{
                  gridRow: `${slot.grid_area.rowStart} / ${slot.grid_area.rowEnd}`,
                  gridColumn: `${slot.grid_area.colStart} / ${slot.grid_area.colEnd}`,
                }}
                className={`group relative flex flex-col items-center justify-between overflow-hidden rounded-lg border text-center transition-all duration-200 ease-out hover:scale-[1.02] hover:shadow-[0_6px_18px_rgba(226,137,113,0.18)] active:scale-[0.96] focus:outline-none ${
                  isSwapSource
                    ? 'border-yimory-coral ring-2 ring-yimory-coral bg-yimory-coral-soft/40'
                    : isSwapTargetCandidate
                      ? 'border-dashed border-yimory-coral/70 bg-yimory-coral-soft/20 hover:bg-yimory-coral-soft/40'
                      : upload
                        ? 'border-yimory-border/80 bg-white hover:border-yimory-coral/60'
                        : 'border-dashed border-yimory-border bg-yimory-bg/80 hover:border-yimory-coral/60 hover:bg-yimory-coral-soft/25'
                } ${isCenterHero ? 'p-2 sm:p-3' : 'p-1 sm:p-1.5'}`}
              >
                {/* Header ข้อความด้านบนรูปตรงกลาง (เฉพาะ grid_ring ที่ตั้งค่าไว้ใน layout_config) */}
                {isCenterHero && headerFieldKey && (
                  <div className="w-full truncate pb-1 text-xs font-semibold tracking-wide text-yimory-ink sm:text-sm">
                    {formattedHeader || (
                      <span className="font-normal text-yimory-muted/70">ชื่อบนกรอบ</span>
                    )}
                  </div>
                )}

                {/* พื้นที่รูปภาพ */}
                <div
                  className={`relative flex w-full flex-1 items-center justify-center overflow-hidden rounded-md bg-yimory-sand/50 ${
                    isSingleCanvas ? 'aspect-[3/4]' : isCenterHero ? 'min-h-[110px] sm:min-h-[170px]' : 'aspect-[3/4]'
                  }`}
                >
                  {upload?.thumb_url ? (
                    <img
                      src={upload.thumb_url}
                      alt={slot.label_display}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1 px-1 text-yimory-muted/80">
                      <ImagePlus className={isCenterHero || isSingleCanvas ? 'h-5 w-5 sm:h-6 sm:w-6' : 'h-4 w-4'} />
                      {!readOnly && (isCenterHero || isSingleCanvas) && (
                        <span className="text-[10px] sm:text-xs">แตะเพื่ออัปโหลด</span>
                      )}
                    </div>
                  )}

                  {/* Warning badge (สีเหลือง ไม่บล็อก) */}
                  {hasWarning && (
                    <span
                      title={
                        [
                          isLowRes ? 'ภาพความละเอียดต่ำกว่า 800px' : '',
                          isDuplicate ? 'พบภาพซ้ำกับช่องอื่นในออเดอร์นี้' : '',
                        ]
                          .filter(Boolean)
                          .join(' • ')
                      }
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-sm"
                    >
                      <AlertTriangle className="h-3 w-3" />
                    </span>
                  )}

                  {/* Swap indicator */}
                  {isSwapSource && (
                    <span className="absolute inset-0 flex items-center justify-center bg-yimory-coral/25">
                      <span className="inline-flex items-center gap-1 rounded-full bg-yimory-coral px-2 py-0.5 text-[10px] font-medium text-white shadow">
                        <ArrowLeftRight className="h-3 w-3" />
                        เลือกช่องปลายทาง
                      </span>
                    </span>
                  )}
                </div>

                {/* ป้ายชื่อช่อง / Footer ใต้รูปกลาง */}
                {isCenterHero && (footerTitleKey || footerDateKey) ? (
                  <div className="w-full pt-1.5 leading-tight">
                    {footerTitleKey && (
                      <div className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-yimory-ink sm:text-xs">
                        {footerTitle || 'FIRST YEAR'}
                      </div>
                    )}
                    {footerDateKey && (
                      <div className="truncate text-[10px] text-yimory-muted sm:text-xs">
                        {footerDate || 'DD MMM YYYY'}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 w-full truncate text-[11px] font-medium tracking-tight text-yimory-ink/80 sm:text-xs">
                    {getResolvedSlotLabel(slot, fieldValues)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
