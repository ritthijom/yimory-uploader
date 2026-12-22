import { Check, Loader2 } from 'lucide-react';
import type { Product, ProductField, VariantOption } from '../types/domain';

interface DynamicFieldsFormProps {
  product: Product;
  fields: ProductField[];
  selectedVariant: Record<string, string>;
  fieldValues: Record<string, string>;
  readOnly: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  onChangeVariant: (key: string, value: string) => void;
  onChangeField: (key: string, value: string) => void;
}

const SWATCH_COLORS: Record<string, { bg: string; ring?: string }> = {
  white: { bg: 'linear-gradient(135deg, #FFFFFF 0%, #F4F1EC 100%)' },
  natural_wood: { bg: 'linear-gradient(135deg, #DFC5A4 0%, #C6A378 100%)' },
  warm_white: { bg: 'linear-gradient(135deg, #FFFDF9 0%, #F7F1E8 100%)' },
  soft_beige: { bg: 'linear-gradient(135deg, #EFE5D8 0%, #E0D2BE 100%)' },
  custom: { bg: 'linear-gradient(135deg, #F7B538 0%, #E28971 50%, #C6A378 100%)' },
};

function splitLabelAndHint(label: string): { main: string; hint: string | null } {
  const match = label.match(/^(.+?)\s*\((.+)\)$/);
  if (!match) return { main: label, hint: null };
  return { main: match[1].trim(), hint: match[2].trim() };
}

function hasColorSwatches(options: VariantOption[]): boolean {
  return options.length > 0 && options.every((o) => Boolean(SWATCH_COLORS[o.value]));
}

export function DynamicFieldsForm({
  product,
  fields,
  selectedVariant,
  fieldValues,
  readOnly,
  saveState,
  onChangeVariant,
  onChangeField,
}: DynamicFieldsFormProps) {
  return (
    <div className="space-y-6">
      {/* Header + Auto-save indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yimory-border/80 pb-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-yimory-brown">
            ปรับแต่งกรอบและข้อความ
          </h2>
          <p className="mt-0.5 text-sm text-yimory-muted">
            เลือกตัวเลือกที่ต้องการ ระบบบันทึกให้อัตโนมัติ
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

      {/* Product Variants — Apple-style spacious cards & color swatches */}
      {product.variants && product.variants.length > 0 && (
        <div className="space-y-6">
          {product.variants.map((variant, idx) => {
            const currentValue = selectedVariant[variant.key] ?? variant.default ?? '';
            const isColorGroup = hasColorSwatches(variant.options);

            return (
              <div key={variant.key} className="space-y-3">
                <div className="flex items-baseline gap-2">
                  <span className="text-base sm:text-lg font-semibold tracking-tight text-yimory-ink">
                    {idx + 1}. {variant.label}.
                  </span>
                  <span className="text-sm text-yimory-muted">
                    {isColorGroup ? 'เลือกสีที่ชอบ' : 'เลือกแบบที่ต้องการ'}
                  </span>
                </div>

                {isColorGroup ? (
                  <div className="grid grid-cols-2 gap-3">
                    {variant.options.map((opt) => {
                      const active = currentValue === opt.value;
                      const swatch = SWATCH_COLORS[opt.value];
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={readOnly}
                          onClick={() => onChangeVariant(variant.key, opt.value)}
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
                            style={{ background: swatch?.bg }}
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
                          onClick={() => onChangeVariant(variant.key, opt.value)}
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
      {product.variants && product.variants.length > 0 && fields.length > 0 && (
        <hr className="border-yimory-border/80" />
      )}

      {/* Dynamic Product Fields */}
      <div className="space-y-5">
        {fields.map((field) => {
          const val = fieldValues[field.field_key] ?? '';
          const selectOptions = Array.isArray(field.options) ? field.options : [];
          const isSelectSwatch = field.input_type === 'select' && hasColorSwatches(selectOptions);

          return (
            <div key={field.id} className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor={`field-${field.field_key}`}
                  className="text-base font-semibold text-yimory-ink"
                >
                  {field.label_th}
                  {field.is_required && <span className="ml-1 text-yimory-coral">*</span>}
                </label>
                {field.max_length && field.input_type !== 'select' && (
                  <span className="text-xs sm:text-sm text-yimory-muted">
                    {val.length}/{field.max_length}
                  </span>
                )}
              </div>

              {field.input_type === 'select' && selectOptions.length > 0 ? (
                <div className={`grid gap-2.5 ${isSelectSwatch ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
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
                          onClick={() => onChangeField(field.field_key, opt.value)}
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
                        onClick={() => onChangeField(field.field_key, opt.value)}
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
              ) : (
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
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
