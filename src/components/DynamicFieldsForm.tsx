import { Check, Loader2 } from 'lucide-react';
import type { Product, ProductField } from '../types/domain';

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
    <div className="space-y-5">
      {/* Auto-save status header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-yimory-ink">รายละเอียดกรอบและข้อความ</h2>
        <div className="text-sm text-yimory-muted">
          {saveState === 'saving' && (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
              กำลังบันทึก...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Check className="h-4 w-4" />
              บันทึกอัตโนมัติแล้ว
            </span>
          )}
          {saveState === 'error' && (
            <span className="text-rose-600">บันทึกไม่สำเร็จ กรุณาลองใหม่</span>
          )}
        </div>
      </div>

      {/* Product Variants (ขนาด / ประเภทกรอบ / สีกรอบ) */}
      {product.variants && product.variants.length > 0 && (
        <div className="space-y-4 rounded-2xl border border-yimory-border/80 bg-yimory-bg/50 p-4">
          {product.variants.map((variant) => {
            const currentValue = selectedVariant[variant.key] ?? variant.default ?? '';
            return (
              <div key={variant.key}>
                <label className="mb-2 block text-sm sm:text-base font-medium text-yimory-ink">
                  {variant.label}
                </label>
                <div className="flex flex-wrap gap-2.5">
                  {variant.options.map((opt) => {
                    const active = currentValue === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={readOnly}
                        onClick={() => onChangeVariant(variant.key, opt.value)}
                        className={`rounded-full border px-4 py-2 text-sm sm:text-base font-medium transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100 disabled:active:scale-100 ${
                          active
                            ? 'border-yimory-coral bg-yimory-coral-soft text-yimory-coral shadow-sm'
                            : 'border-yimory-border bg-white text-yimory-ink hover:border-yimory-coral/40 hover:bg-yimory-sand/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dynamic Product Fields */}
      <div className="space-y-4">
        {fields.map((field) => {
          const val = fieldValues[field.field_key] ?? '';
          return (
            <div key={field.id}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label
                  htmlFor={`field-${field.field_key}`}
                  className="text-sm sm:text-base font-medium text-yimory-ink"
                >
                  {field.label_th}
                  {field.is_required && <span className="ml-1 text-yimory-coral">*</span>}
                </label>
                {field.max_length && field.input_type !== 'select' && (
                  <span className="text-xs text-yimory-muted">
                    {val.length}/{field.max_length}
                  </span>
                )}
              </div>

              {field.input_type === 'select' && Array.isArray(field.options) ? (
                <div className="flex flex-wrap gap-2.5">
                  {field.options.map((opt) => {
                    const active = (val || field.default_value || '') === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={readOnly}
                        onClick={() => onChangeField(field.field_key, opt.value)}
                        className={`rounded-full border px-4 py-2 text-sm sm:text-base font-medium transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:scale-100 disabled:active:scale-100 ${
                          active
                            ? 'border-yimory-coral bg-yimory-coral-soft text-yimory-coral shadow-sm'
                            : 'border-yimory-border bg-white text-yimory-ink hover:border-yimory-coral/40 hover:bg-yimory-sand/60'
                        }`}
                      >
                        {opt.label}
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
