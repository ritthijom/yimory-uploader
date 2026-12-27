import { Calendar, Check, CheckCircle2, Edit2, Loader2, Palette, SmilePlus, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  CLOCK_BG_PRESETS,
  resolveClockLayerColors,
  SOFT_PASTEL_SWATCHES,
} from '../lib/clockPalettes';
import type { Product, ProductField, VariantOption } from '../types/domain';
import { SymbolPickerTray } from './SymbolPickerTray';

interface DynamicFieldsFormProps {
  product: Product;
  fields: ProductField[];
  selectedVariant: Record<string, string>;
  fieldValues: Record<string, string>;
  readOnly: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  onChangeVariant: (key: string, value: string) => void;
  onChangeVariantsBatch?: (updates: Record<string, string>) => void;
  onChangeField: (key: string, value: string) => void;
}

const SWATCH_COLORS: Record<string, { bg: string }> = {
  white: { bg: 'linear-gradient(135deg, #FFFFFF 0%, #F4F1EC 100%)' },
  natural_wood: { bg: 'linear-gradient(135deg, #DFC5A4 0%, #C6A378 100%)' },
  warm_white: { bg: 'linear-gradient(135deg, #FFFDF9 0%, #F8F3EC 100%)' },
  soft_beige: { bg: 'linear-gradient(135deg, #F8F1E7 0%, #ECE0CE 100%)' },
  blush_pink: { bg: 'linear-gradient(135deg, #FDF2F2 0%, #F7DFDF 100%)' },
  baby_blue: { bg: 'linear-gradient(135deg, #F0F6FB 0%, #DCEBF6 100%)' },
  sage_mint: { bg: 'linear-gradient(135deg, #F1F8F2 0%, #DCECE0 100%)' },
  soft_lavender: { bg: 'linear-gradient(135deg, #F6F2FB 0%, #E7DFF5 100%)' },
  custom: { bg: 'linear-gradient(135deg, #F7B538 0%, #E28971 50%, #C6A378 100%)' },
};

const SHORT_MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** แปลงค่า YYYY-MM-DD จากปฏิทินเป็นรูปแบบมาตรฐาน YIMORY เช่น "20 Dec 2019" */
function formatStandardDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return isoDate;
  return `${day} ${SHORT_MONTHS_EN[monthIdx]} ${year}`;
}

/** แปลงค่าที่บันทึกไว้ เช่น "20 Dec 2019" กลับเป็น YYYY-MM-DD สำหรับ <input type="date"> */
function parseStandardDateToIso(displayDate: string): string {
  const trimmed = displayDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3})[,.]?\s+(\d{4})$/);
  if (!match) return '';
  const day = Number(match[1]);
  const monStr = match[2].toLowerCase();
  const year = Number(match[3]);
  const monthIdx = SHORT_MONTHS_EN.findIndex((m) => m.toLowerCase() === monStr);
  if (monthIdx < 0 || day < 1 || day > 31) return '';
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function splitLabelAndHint(label: string): { main: string; hint: string | null } {
  const match = label.match(/^(.+?)\s*\((.+)\)$/);
  if (!match) return { main: label, hint: null };
  return { main: match[1].trim(), hint: match[2].trim() };
}

function getOptionSwatchBg(opt: VariantOption): string | null {
  if (opt.colorHex) return opt.colorHex;
  return SWATCH_COLORS[opt.value]?.bg ?? null;
}

function hasColorSwatches(options: VariantOption[]): boolean {
  return options.length > 0 && options.every((o) => Boolean(getOptionSwatchBg(o)));
}

function smoothScrollToElement(el: HTMLElement | null) {
  if (!el) return;
  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(() => {
    el.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'center',
    });
  }, 180);
}

export function DynamicFieldsForm({
  product,
  fields,
  selectedVariant,
  fieldValues,
  readOnly,
  saveState,
  onChangeVariant,
  onChangeVariantsBatch,
  onChangeField,
}: DynamicFieldsFormProps) {
  const variantRefs = useRef<(HTMLDivElement | null)[]>([]);
  const fieldRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [openInsertTrayFieldKey, setOpenInsertTrayFieldKey] = useState<string | null>(null);
  const [overridePreselected, setOverridePreselected] = useState(false);
  const [bgPickerTab, setBgPickerTab] = useState<'presets' | 'custom'>(() =>
    selectedVariant?.bg_tone === 'custom_2layer' ? 'custom' : 'presets',
  );

  const isClockRing = product.layout_type === 'clock_ring';
  const resolvedClockColors = resolveClockLayerColors(selectedVariant);

  const applyVariantUpdates = (updates: Record<string, string>) => {
    if (onChangeVariantsBatch) {
      onChangeVariantsBatch(updates);
    } else {
      for (const [k, v] of Object.entries(updates)) {
        onChangeVariant(k, v);
      }
    }
  };

  const variants = product.variants ?? [];
  const decorationFieldKey = product.layout_config?.centerHeaderDecorationField ?? 'name_decoration';

  // รองรับทั้งแบบใหม่ (_locked_keys = "size,frame_depth") และแบบเดิม (_locked_by_admin = "true")
  const lockedKeySet = new Set<string>(
    overridePreselected
      ? []
      : selectedVariant?._locked_keys
        ? selectedVariant._locked_keys
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean)
        : selectedVariant?._locked_by_admin === 'true'
          ? variants.map((v) => v.key)
          : [],
  );

  const lockedVariants = variants.filter((v) => lockedKeySet.has(v.key));
  const unlockedVariants = variants.filter((v) => !lockedKeySet.has(v.key));

  const handleSelectVariantAndAdvance = (idx: number, key: string, value: string) => {
    onChangeVariant(key, value);
    // เลื่อนไปยังหัวข้อถัดไปอัตโนมัติแบบ Apple Configurator
    if (idx + 1 < unlockedVariants.length) {
      smoothScrollToElement(variantRefs.current[idx + 1]);
    } else if (fields.length > 0) {
      smoothScrollToElement(fieldRefs.current[0]);
    }
  };

  const handleSelectFieldAndAdvance = (idx: number, key: string, value: string) => {
    onChangeField(key, value);
    if (idx + 1 < fields.length) {
      smoothScrollToElement(fieldRefs.current[idx + 1]);
    }
  };

  const handleInsertSymbolIntoText = (field: ProductField, symbol: string) => {
    const current = fieldValues[field.field_key] ?? '';
    const next = current + symbol;
    if (field.max_length && next.length > field.max_length) return;
    onChangeField(field.field_key, next);
  };

  return (
    <div className="space-y-6">
      {/* Header + Auto-save indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yimory-border/80 pb-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-yimory-brown">
            ปรับแต่งกรอบและข้อความ
          </h2>
          <p className="mt-0.5 text-sm text-yimory-muted">
            เลือกตัวเลือกทีละขั้น ระบบจะเลื่อนไปยังหัวข้อถัดไปและบันทึกให้อัตโนมัติ
          </p>
        </div>
        <div className="text-sm">
          {saveState === 'saving' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-yimory-sand px-3 py-1 text-yimory-ink">
              <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
              กำลังบันทึก...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 font-medium text-emerald-700">
              <Check className="h-4 w-4" />
              บันทึกแล้ว
            </span>
          )}
          {saveState === 'error' && (
            <span className="rounded-full bg-rose-50 px-3 py-1 font-medium text-rose-600">
              บันทึกไม่สำเร็จ
            </span>
          )}
        </div>
      </div>

      {/* 1) ส่วนสรุปหัวข้อที่แอดมินเลือกไว้ให้แล้วจากแชท (เฉพาะหัวข้อที่แอดมินกดเลือก) */}
      {lockedVariants.length > 0 && (
        <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/50 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <h3 className="text-base font-semibold text-yimory-brown">
                  ตัวเลือกกรอบที่คุณยืนยันไว้ในแชท
                </h3>
                <p className="text-xs sm:text-sm text-yimory-muted">
                  แอดมินตั้งค่าไว้ให้เรียบร้อยแล้ว ไม่ต้องเลือกซ้ำค่ะ
                </p>
              </div>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => setOverridePreselected(true)}
                className="inline-flex items-center gap-1 rounded-full border border-yimory-border bg-white px-3 py-1 text-xs font-medium text-yimory-muted transition hover:border-yimory-coral/50 hover:text-yimory-ink active:scale-95"
              >
                <Edit2 className="h-3.5 w-3.5" />
                เปลี่ยนตัวเลือก
              </button>
            )}
          </div>

          <div
            className={`mt-3.5 grid grid-cols-1 gap-2 ${
              lockedVariants.length === 1
                ? 'sm:grid-cols-1'
                : lockedVariants.length === 2
                  ? 'sm:grid-cols-2'
                  : 'sm:grid-cols-3'
            }`}
          >
            {lockedVariants.map((variant) => {
              const currentVal = selectedVariant[variant.key] ?? variant.default ?? '';
              const opt = variant.options.find((o) => o.value === currentVal);
              const { main } = splitLabelAndHint(opt?.label ?? currentVal ?? '-');
              const swatchBg = opt ? getOptionSwatchBg(opt) : SWATCH_COLORS[currentVal]?.bg ?? null;
              return (
                <div
                  key={variant.key}
                  className="flex items-center gap-2.5 rounded-xl border border-yimory-border/80 bg-white px-3.5 py-2.5"
                >
                  {swatchBg && (
                    <span
                      className="h-5 w-5 shrink-0 rounded-full shadow-inner ring-1 ring-yimory-border"
                      style={{ background: swatchBg }}
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[11px] text-yimory-muted">{variant.label}</p>
                    <p className="truncate text-sm font-semibold text-yimory-ink">{main}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2) ส่วนหัวข้อที่แอดมินปล่อยให้ลูกค้าเลือกเอง (แสดงสไตล์การ์ด Apple + วงกลมสี) */}
      {unlockedVariants.length > 0 && (
        <div className="space-y-6">
          {unlockedVariants.map((variant, idx) => {
            const currentValue = selectedVariant[variant.key] ?? variant.default ?? '';
            const isColorGroup = hasColorSwatches(variant.options);
            const isTwoLayerClockBg = isClockRing && variant.key === 'bg_tone';

            return (
              <div
                key={variant.key}
                ref={(el) => {
                  variantRefs.current[idx] = el;
                }}
                className="scroll-mt-24 space-y-3"
              >
                <div className="flex items-baseline gap-2">
                  <span className="text-base sm:text-lg font-semibold tracking-tight text-yimory-ink">
                    {idx + 1}. {isTwoLayerClockBg ? 'สีพื้นหลัง 2 ชั้น (ด้านนอก + หน้าปัดด้านใน).' : `${variant.label}.`}
                  </span>
                  <span className="text-sm text-yimory-muted">
                    {isTwoLayerClockBg
                      ? 'เลือกคู่สีแนะนำ 10 เฉด หรือจับคู่สีเองได้'
                      : isColorGroup
                        ? 'เลือกสีที่ชอบ'
                        : 'เลือกแบบที่ต้องการ'}
                  </span>
                </div>

                {isTwoLayerClockBg ? (
                  <div className="space-y-3">
                    {/* Mode switcher: คู่สีแนะนำ 10 เฉด / เลือกสีเอง 2 ชั้น */}
                    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-yimory-sand/70 p-1">
                      <button
                        type="button"
                        onClick={() => setBgPickerTab('presets')}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition ${
                          bgPickerTab === 'presets'
                            ? 'bg-white text-yimory-brown shadow-sm'
                            : 'text-yimory-muted hover:text-yimory-ink'
                        }`}
                      >
                        <Sparkles className="h-4 w-4 text-yimory-sun" />
                        คู่สีแนะนำ (10 เฉด)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBgPickerTab('custom')}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition ${
                          bgPickerTab === 'custom'
                            ? 'bg-white text-yimory-brown shadow-sm'
                            : 'text-yimory-muted hover:text-yimory-ink'
                        }`}
                      >
                        <Palette className="h-4 w-4 text-yimory-coral" />
                        เลือกสีเอง 2 ชั้น
                      </button>
                    </div>

                    {bgPickerTab === 'presets' ? (
                      <div className="grid grid-cols-2 gap-2.5">
                        {CLOCK_BG_PRESETS.map((preset) => {
                          const active =
                            selectedVariant?.bg_tone === preset.id ||
                            (!selectedVariant?.bg_tone && preset.id === CLOCK_BG_PRESETS[0].id);
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={readOnly}
                              onClick={() => {
                                applyVariantUpdates({
                                  bg_tone: preset.id,
                                  bg_outer: preset.outerHex,
                                  bg_inner: preset.innerHex,
                                });
                                if (idx + 1 < unlockedVariants.length) {
                                  smoothScrollToElement(variantRefs.current[idx + 1]);
                                } else if (fields.length > 0) {
                                  smoothScrollToElement(fieldRefs.current[0]);
                                }
                              }}
                              className={`group relative flex items-center gap-3 rounded-2xl border-2 px-3 py-3 text-left transition-all duration-200 hover:scale-[1.02] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 ${
                                active
                                  ? 'border-yimory-coral bg-yimory-coral-soft/40 shadow-[0_6px_18px_rgba(226,137,113,0.16)] ring-2 ring-yimory-coral/15'
                                  : 'border-yimory-border bg-white hover:border-yimory-ink/35 hover:shadow-soft'
                              }`}
                            >
                              {/* Dual-layer circular swatch (Outer ring + Inner dial circle) */}
                              <span
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-inner ring-1 ring-black/10"
                                style={{ backgroundColor: preset.outerHex }}
                              >
                                <span
                                  className="h-5 w-5 rounded-full shadow-sm ring-1 ring-black/10"
                                  style={{ backgroundColor: preset.innerHex }}
                                />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-yimory-ink">
                                  {preset.nameTh}
                                </p>
                                <p className="truncate text-[11px] text-yimory-muted">
                                  {preset.nameEn}
                                </p>
                              </div>
                              {active && (
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-yimory-coral text-white">
                                  <Check className="h-3 w-3" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-4 rounded-2xl border border-yimory-border bg-yimory-bg/70 p-4">
                        {/* Layer 1: Outer Background */}
                        <div>
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-yimory-ink">
                              ชั้นที่ 1: สีพื้นหลังด้านนอก
                            </span>
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-yimory-border bg-white px-2.5 py-1 text-xs font-medium text-yimory-ink">
                              <input
                                type="color"
                                disabled={readOnly}
                                value={resolvedClockColors.outerHex}
                                onChange={(e) =>
                                  applyVariantUpdates({
                                    bg_tone: 'custom_2layer',
                                    bg_outer: e.target.value,
                                    bg_inner: resolvedClockColors.innerHex,
                                  })
                                }
                                className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                              />
                              <span>จิ้มสีเอง</span>
                            </label>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {SOFT_PASTEL_SWATCHES.map((sw) => {
                              const active =
                                resolvedClockColors.outerHex.toLowerCase() === sw.hex.toLowerCase();
                              return (
                                <button
                                  key={`outer-${sw.hex}`}
                                  type="button"
                                  disabled={readOnly}
                                  title={sw.name}
                                  onClick={() =>
                                    applyVariantUpdates({
                                      bg_tone: 'custom_2layer',
                                      bg_outer: sw.hex,
                                      bg_inner: resolvedClockColors.innerHex,
                                    })
                                  }
                                  className={`h-8 w-8 rounded-full shadow-inner ring-2 transition hover:scale-110 active:scale-95 ${
                                    active
                                      ? 'ring-yimory-coral ring-offset-2'
                                      : 'ring-black/10'
                                  }`}
                                  style={{ backgroundColor: sw.hex }}
                                />
                              );
                            })}
                          </div>
                        </div>

                        {/* Layer 2: Inner Clock Dial */}
                        <div className="border-t border-yimory-border/70 pt-3.5">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-yimory-ink">
                              ชั้นที่ 2: สีวงกลมหน้าปัดด้านใน
                            </span>
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-yimory-border bg-white px-2.5 py-1 text-xs font-medium text-yimory-ink">
                              <input
                                type="color"
                                disabled={readOnly}
                                value={resolvedClockColors.innerHex}
                                onChange={(e) =>
                                  applyVariantUpdates({
                                    bg_tone: 'custom_2layer',
                                    bg_outer: resolvedClockColors.outerHex,
                                    bg_inner: e.target.value,
                                  })
                                }
                                className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                              />
                              <span>จิ้มสีเอง</span>
                            </label>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {SOFT_PASTEL_SWATCHES.map((sw) => {
                              const active =
                                resolvedClockColors.innerHex.toLowerCase() === sw.hex.toLowerCase();
                              return (
                                <button
                                  key={`inner-${sw.hex}`}
                                  type="button"
                                  disabled={readOnly}
                                  title={sw.name}
                                  onClick={() =>
                                    applyVariantUpdates({
                                      bg_tone: 'custom_2layer',
                                      bg_outer: resolvedClockColors.outerHex,
                                      bg_inner: sw.hex,
                                    })
                                  }
                                  className={`h-8 w-8 rounded-full shadow-inner ring-2 transition hover:scale-110 active:scale-95 ${
                                    active
                                      ? 'ring-yimory-coral ring-offset-2'
                                      : 'ring-black/10'
                                  }`}
                                  style={{ backgroundColor: sw.hex }}
                                />
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : isColorGroup ? (
                  <div
                    className={`grid gap-3 ${
                      variant.options.length > 2 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {variant.options.map((opt) => {
                      const active = currentValue === opt.value;
                      const swatchBg = getOptionSwatchBg(opt);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          onClick={() => handleSelectVariantAndAdvance(idx, variant.key, opt.value)}
                          className={`group relative flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 px-4 py-4 text-center transition-all duration-200 ease-out hover:scale-[1.02] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100 ${
                            active
                              ? 'border-yimory-coral bg-yimory-coral-soft/40 shadow-[0_6px_20px_rgba(226,137,113,0.16)] ring-2 ring-yimory-coral/15'
                              : 'border-yimory-border bg-white hover:border-yimory-ink/35 hover:shadow-soft'
                          }`}
                        >
                          <span
                            className={`h-9 w-9 rounded-full shadow-inner ring-2 transition-transform duration-200 group-hover:scale-105 ${
                              active ? 'ring-yimory-coral ring-offset-2' : 'ring-yimory-border'
                            }`}
                            style={{ background: swatchBg ?? undefined }}
                          />
                          <span className="text-sm sm:text-base font-medium text-yimory-ink">
                            {opt.label}
                          </span>
                          {active && (
                            <span className="absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full bg-yimory-coral text-white">
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {variant.options.map((opt) => {
                      const active = currentValue === opt.value;
                      const { main, hint } = splitLabelAndHint(opt.label);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          onClick={() => handleSelectVariantAndAdvance(idx, variant.key, opt.value)}
                          className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-4 text-left transition-all duration-200 ease-out hover:scale-[1.015] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100 ${
                            active
                              ? 'border-yimory-coral bg-yimory-coral-soft/40 shadow-[0_6px_20px_rgba(226,137,113,0.16)] ring-2 ring-yimory-coral/15'
                              : 'border-yimory-border bg-white hover:border-yimory-ink/35 hover:shadow-soft'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-base font-semibold text-yimory-ink">{main}</p>
                            {hint && (
                              <p className="mt-0.5 text-xs sm:text-sm text-yimory-muted">{hint}</p>
                            )}
                          </div>
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                              active
                                ? 'border-yimory-coral bg-yimory-coral text-white'
                                : 'border-yimory-border bg-yimory-bg'
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Divider */}
      {variants.length > 0 && fields.length > 0 && (
        <hr className="border-yimory-border/80" />
      )}

      {/* Dynamic Product Fields */}
      <div className="space-y-6">
        {fields.map((field, idx) => {
          const val = fieldValues[field.field_key] ?? '';
          const selectOptions = Array.isArray(field.options) ? field.options : [];
          const isDecorationField = field.field_key === decorationFieldKey;
          const isDateField =
            field.input_type === 'text' &&
            (field.field_key === 'milestone_date' || field.field_key.includes('date'));
          const isSelectSwatch = field.input_type === 'select' && hasColorSwatches(selectOptions);
          const isTextWithEmojiInsert =
            field.input_type === 'text' &&
            !isDateField &&
            (field.field_key === product.layout_config?.centerHeaderField ||
              field.field_key.includes('name') ||
              field.field_key.includes('title'));

          return (
            <div
              key={field.id}
              ref={(el) => {
                fieldRefs.current[idx] = el;
              }}
              className="scroll-mt-24 space-y-2.5"
            >
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor={`field-${field.field_key}`}
                  className="text-base font-semibold text-yimory-ink"
                >
                  {unlockedVariants.length + idx + 1}. {field.label_th}
                  {field.is_required && <span className="ml-1 text-yimory-coral">*</span>}
                </label>
                {field.max_length && field.input_type !== 'select' && (
                  <span className="text-xs sm:text-sm text-yimory-muted">
                    {val.length}/{field.max_length}
                  </span>
                )}
              </div>

              {isDecorationField ? (
                <div className="space-y-2">
                  <p className="text-xs sm:text-sm text-yimory-muted">
                    แตะเลือกสัญลักษณ์ข้างชื่อได้หลายแบบ (พรีวิวจะเปลี่ยนทันที)
                  </p>
                  <SymbolPickerTray
                    selectedValue={val || field.default_value || 'heart'}
                    showNoneOption
                    disabled={readOnly}
                    onSelect={(sym) => handleSelectFieldAndAdvance(idx, field.field_key, sym)}
                  />
                </div>
              ) : field.input_type === 'select' && selectOptions.length > 0 ? (
                <div
                  className={`grid gap-2.5 ${
                    isSelectSwatch ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {selectOptions.map((opt) => {
                    const active = (val || field.default_value || '') === opt.value;
                    const { main, hint } = splitLabelAndHint(opt.label);
                    const swatch = SWATCH_COLORS[opt.value];

                    if (isSelectSwatch && swatch) {
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          onClick={() => handleSelectFieldAndAdvance(idx, field.field_key, opt.value)}
                          className={`relative flex flex-col items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3.5 text-center transition-all duration-200 hover:scale-[1.02] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 ${
                            active
                              ? 'border-yimory-coral bg-yimory-coral-soft/40 ring-2 ring-yimory-coral/15'
                              : 'border-yimory-border bg-white hover:border-yimory-ink/35'
                          }`}
                        >
                          <span
                            className={`h-8 w-8 rounded-full shadow-inner ring-2 ${
                              active ? 'ring-yimory-coral ring-offset-2' : 'ring-yimory-border'
                            }`}
                            style={{ background: swatch.bg }}
                          />
                          <span className="text-xs sm:text-sm font-medium text-yimory-ink">
                            {main}
                          </span>
                        </button>
                      );
                    }

                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={readOnly}
                        onClick={() => handleSelectFieldAndAdvance(idx, field.field_key, opt.value)}
                        className={`flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-3.5 text-left transition-all duration-200 hover:scale-[1.015] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 ${
                          active
                            ? 'border-yimory-coral bg-yimory-coral-soft/40 shadow-[0_6px_20px_rgba(226,137,113,0.16)] ring-2 ring-yimory-coral/15'
                            : 'border-yimory-border bg-white hover:border-yimory-ink/35 hover:shadow-soft'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm sm:text-base font-semibold text-yimory-ink">
                            {main}
                          </p>
                          {hint && (
                            <p className="mt-0.5 text-xs sm:text-sm text-yimory-muted">{hint}</p>
                          )}
                        </div>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                            active
                              ? 'border-yimory-coral bg-yimory-coral text-white'
                              : 'border-yimory-border bg-yimory-bg'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : field.input_type === 'textarea' ? (
                <textarea
                  id={`field-${field.field_key}`}
                  rows={3}
                  disabled={readOnly}
                  maxLength={field.max_length ?? undefined}
                  value={val}
                  onChange={(e) => onChangeField(field.field_key, e.target.value)}
                  placeholder="ระบุข้อความเพิ่มเติม (ถ้ามี)"
                  className="input-minimal resize-none"
                />
              ) : isDateField ? (
                <div className="space-y-2.5 rounded-2xl border border-yimory-border bg-yimory-bg/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-yimory-muted">
                      <Calendar className="h-4 w-4 text-yimory-coral" />
                      เลือกจากปฏิทิน ระบบจัดรูปแบบให้อัตโนมัติ (เช่น{' '}
                      <strong className="font-semibold text-yimory-ink">20 Dec 2019</strong>)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="date"
                      disabled={readOnly}
                      value={parseStandardDateToIso(val)}
                      onChange={(e) => {
                        const iso = e.target.value;
                        onChangeField(field.field_key, iso ? formatStandardDate(iso) : '');
                      }}
                      className="input-minimal bg-white"
                    />
                    <input
                      id={`field-${field.field_key}`}
                      type="text"
                      disabled={readOnly}
                      maxLength={field.max_length ?? undefined}
                      value={val}
                      onChange={(e) => onChangeField(field.field_key, e.target.value)}
                      placeholder="เช่น 20 Dec 2019"
                      className="input-minimal bg-white font-medium"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      id={`field-${field.field_key}`}
                      type="text"
                      disabled={readOnly}
                      maxLength={field.max_length ?? undefined}
                      value={val}
                      onChange={(e) => onChangeField(field.field_key, e.target.value)}
                      placeholder={field.default_value ?? ''}
                      className="input-minimal"
                    />
                    {isTextWithEmojiInsert && !readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenInsertTrayFieldKey((cur) =>
                            cur === field.field_key ? null : field.field_key,
                          )
                        }
                        title="เพิ่มอิโมจิ / สัญลักษณ์ในข้อความ"
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-3 text-sm font-medium transition active:scale-95 ${
                          openInsertTrayFieldKey === field.field_key
                            ? 'border-yimory-coral bg-yimory-coral-soft text-yimory-coral'
                            : 'border-yimory-border bg-white text-yimory-ink hover:bg-yimory-sand'
                        }`}
                      >
                        <SmilePlus className="h-5 w-5" />
                      </button>
                    )}
                  </div>

                  {openInsertTrayFieldKey === field.field_key && !readOnly && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-yimory-muted">
                        แตะเพื่อเพิ่มสัญลักษณ์/อิโมจิผสมลงในข้อความได้หลายตัว:
                      </p>
                      <SymbolPickerTray
                        disabled={readOnly}
                        onSelect={(sym) => handleInsertSymbolIntoText(field, sym)}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
