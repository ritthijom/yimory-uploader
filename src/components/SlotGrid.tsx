import { AlertTriangle, ArrowLeftRight, ImagePlus } from 'lucide-react';
import { LOW_RES_THRESHOLD_PX } from '../lib/imageUtils';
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
  const isSingleCanvas = product.layout_type === 'single_canvas' || (cols === 1 && rows === 1);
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

  const headerFieldKey = product.layout_config?.centerHeaderField;
  const decorationFieldKey = product.layout_config?.centerHeaderDecorationField;
  const footerTitleKey = product.layout_config?.centerFooterTitleField;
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
  const footerDate = footerDateKey ? (fieldValues[footerDateKey] ?? '').trim() : '';

  const formattedHeader = headerText
    ? decorationSymbol
      ? `${decorationSymbol} ${headerText} ${decorationSymbol}`
      : headerText
    : '';

  return (
    <div
      className={`mx-auto w-full rounded-2xl p-3 sm:p-5 transition-colors shadow-frame ${
        isSingleCanvas ? 'max-w-sm' : 'max-w-xl'
      } ${
        customFrameHex
          ? 'ring-1 ring-black/15'
          : isWoodFrame
            ? 'bg-[#D8BE9E] ring-1 ring-[#C2A47E]'
            : 'bg-white ring-1 ring-yimory-border'
      }`}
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
                        {footerDate || 'DD MMM, YY'}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-1 w-full truncate text-[11px] font-medium tracking-tight text-yimory-ink/80 sm:text-xs">
                    {slot.label_display}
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
