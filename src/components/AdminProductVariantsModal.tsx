import { Check, Loader2, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { updateAdminProductVariants } from '../lib/api';
import type { Product, ProductVariantDef } from '../types/domain';

interface AdminProductVariantsModalProps {
  jwt: string;
  products: Product[];
  onClose: () => void;
  onUpdated: (updatedProduct: Product) => void;
}

function isColorVariantGroup(key: string): boolean {
  const k = key.toLowerCase();
  return k.includes('color') || k.includes('bg') || k.includes('tone');
}

function slugifyOptionValue(label: string, fallbackPrefix: string): string {
  const ascii = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (ascii.length >= 2) return ascii.slice(0, 32);
  return `${fallbackPrefix}_${Date.now().toString(36)}`;
}

export function AdminProductVariantsModal({
  jwt,
  products,
  onClose,
  onUpdated,
}: AdminProductVariantsModalProps) {
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id ?? '');
  const [draftSkuCode, setDraftSkuCode] = useState<string>('');
  const [draftVariants, setDraftVariants] = useState<ProductVariantDef[]>([]);
  const [newOptionLabels, setNewOptionLabels] = useState<Record<string, string>>({});
  const [newOptionColors, setNewOptionColors] = useState<Record<string, string>>({});

  // เพิ่มหัวข้อตัวเลือกใหม่ (เช่น กล่องของขวัญ / ชนิดกระจก)
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [newGroupFirstOpt, setNewGroupFirstOpt] = useState('');
  const [newGroupIsColor, setNewGroupIsColor] = useState(false);
  const [newGroupFirstColor, setNewGroupFirstColor] = useState('#F6EFE6');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const selectedProduct = products.find((p) => p.id === selectedProductId) ?? products[0];

  useEffect(() => {
    if (!selectedProduct) return;
    const defaultSkuMap: Record<string, string> = {
      'frame-12m': '12FYF',
      'frame-clock-12m': '12CLF',
      'frame-pet-1slot': '01PTF',
    };
    setDraftSkuCode(
      selectedProduct.layout_config?.skuCode ?? defaultSkuMap[selectedProduct.slug] ?? '',
    );
    setDraftVariants(
      (selectedProduct.variants ?? []).map((g) => ({
        ...g,
        options: (g.options ?? []).map((o) => ({ ...o })),
      })),
    );
    setNewOptionLabels({});
    setNewOptionColors({});
    setError(null);
    setSavedNotice(false);
  }, [selectedProduct?.id]);

  const handleAddOptionToGroup = (groupIndex: number) => {
    const group = draftVariants[groupIndex];
    if (!group) return;
    const rawLabel = (newOptionLabels[group.key] ?? '').trim();
    if (!rawLabel) return;

    const existingValues = new Set(group.options.map((o) => o.value));
    let nextValue = slugifyOptionValue(rawLabel, group.key);
    while (existingValues.has(nextValue)) {
      nextValue = `${nextValue}_${Math.floor(Math.random() * 90 + 10)}`;
    }

    const isColor = isColorVariantGroup(group.key);
    const chosenHex = isColor ? newOptionColors[group.key] || '#F6EFE6' : undefined;

    setDraftVariants((prev) =>
      prev.map((g, i) =>
        i === groupIndex
          ? {
              ...g,
              options: [
                ...g.options,
                {
                  value: nextValue,
                  label: rawLabel,
                  ...(chosenHex ? { colorHex: chosenHex } : {}),
                },
              ],
            }
          : g,
      ),
    );
    setNewOptionLabels((prev) => ({ ...prev, [group.key]: '' }));
    setSavedNotice(false);
  };

  const handleRemoveOption = (groupIndex: number, optValue: string) => {
    setDraftVariants((prev) =>
      prev.map((g, i) => {
        if (i !== groupIndex) return g;
        const remaining = g.options.filter((o) => o.value !== optValue);
        if (remaining.length === 0) return g;
        return {
          ...g,
          default: g.default === optValue ? remaining[0].value : g.default,
          options: remaining,
        };
      }),
    );
    setSavedNotice(false);
  };

  const handleSetDefault = (groupIndex: number, optValue: string) => {
    setDraftVariants((prev) =>
      prev.map((g, i) => (i === groupIndex ? { ...g, default: optValue } : g)),
    );
    setSavedNotice(false);
  };

  const handleAddNewGroup = () => {
    const label = newGroupLabel.trim();
    const firstOpt = newGroupFirstOpt.trim();
    if (!label || !firstOpt) {
      setError('กรุณากรอกชื่อหัวข้อใหม่และตัวเลือกแรก');
      return;
    }

    const prefix = newGroupIsColor ? 'color_custom' : 'opt_group';
    const existingKeys = new Set(draftVariants.map((g) => g.key));
    let key = slugifyOptionValue(label, prefix);
    if (newGroupIsColor && !isColorVariantGroup(key)) {
      key = `color_${key}`;
    }
    while (existingKeys.has(key)) {
      key = `${key}_${Math.floor(Math.random() * 90 + 10)}`;
    }

    const optValue = slugifyOptionValue(firstOpt, key);
    setDraftVariants((prev) => [
      ...prev,
      {
        key,
        label,
        default: optValue,
        options: [
          {
            value: optValue,
            label: firstOpt,
            ...(newGroupIsColor ? { colorHex: newGroupFirstColor } : {}),
          },
        ],
      },
    ]);

    setNewGroupLabel('');
    setNewGroupFirstOpt('');
    setNewGroupIsColor(false);
    setShowAddGroup(false);
    setError(null);
    setSavedNotice(false);
  };

  const handleSave = async () => {
    if (!selectedProduct) return;
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const { product } = await updateAdminProductVariants(
        jwt,
        selectedProduct.id,
        draftVariants,
        draftSkuCode,
      );
      onUpdated(product);
      setSavedNotice(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกตัวเลือกสินค้าได้');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/45 p-3 backdrop-blur-[2px] sm:p-4"
      onClick={saving ? undefined : onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-yimory-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5 text-yimory-coral" />
            <div>
              <h2 className="text-lg font-semibold text-yimory-ink">
                จัดการตัวเลือกสินค้า (ขนาด / สี / ประเภท)
              </h2>
              <p className="text-xs text-yimory-muted">
                เพิ่มหรือลบตัวเลือกได้เองทันที มีผลทั้งหน้าลูกค้าและหน้าสร้างออเดอร์
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-full p-1.5 text-yimory-muted hover:bg-yimory-sand"
            aria-label="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Select product + Editable SKU Prefix */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-yimory-ink">
                เลือกสินค้าที่ต้องการแก้ไข
              </label>
              <select
                value={selectedProduct?.id ?? ''}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="input-minimal"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.slug})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-yimory-ink">
                รหัสย่อสินค้า (SKU Prefix)
              </label>
              <input
                type="text"
                maxLength={12}
                value={draftSkuCode}
                onChange={(e) => {
                  setDraftSkuCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  setSavedNotice(false);
                }}
                placeholder="เช่น 12FYF, 12CLF"
                className="input-minimal font-mono uppercase"
              />
              <p className="mt-1 text-[11px] text-yimory-muted">
                ตัวอย่างรหัสออเดอร์: <span className="font-mono font-semibold text-yimory-ink">2612{draftSkuCode || 'SKU'}W-0001</span>
              </p>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800">
              <Check className="h-4 w-4" />
              บันทึกตัวเลือกสินค้าเรียบร้อยแล้ว!
            </div>
          )}

          {/* Variant Groups */}
          <div className="space-y-4">
            {draftVariants.map((group, groupIndex) => {
              const isColor = isColorVariantGroup(group.key);
              const draftLabel = newOptionLabels[group.key] ?? '';
              const draftColor = newOptionColors[group.key] ?? '#F6EFE6';

              return (
                <div
                  key={group.key}
                  className="rounded-2xl border border-yimory-border bg-yimory-bg/60 p-4"
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-yimory-brown">
                      {group.label}{' '}
                      <span className="text-xs font-normal text-yimory-muted">
                        ({group.options.length} ตัวเลือก)
                      </span>
                    </h3>
                  </div>

                  {/* Existing options */}
                  <div className="mb-3 flex flex-wrap gap-2">
                    {group.options.map((opt) => {
                      const isDef = group.default === opt.value;
                      return (
                        <div
                          key={opt.value}
                          className={`inline-flex items-center gap-2 rounded-full border bg-white px-3 py-1.5 text-sm ${
                            isDef ? 'border-yimory-coral ring-1 ring-yimory-coral/25' : 'border-yimory-border'
                          }`}
                        >
                          {opt.colorHex && (
                            <span
                              className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/15"
                              style={{ backgroundColor: opt.colorHex }}
                            />
                          )}
                          <span className="font-medium text-yimory-ink">{opt.label}</span>
                          <button
                            type="button"
                            onClick={() => handleSetDefault(groupIndex, opt.value)}
                            title="ตั้งเป็นค่าเริ่มต้น"
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                              isDef
                                ? 'bg-yimory-coral-soft text-yimory-coral'
                                : 'bg-yimory-sand/70 text-yimory-muted hover:text-yimory-ink'
                            }`}
                          >
                            {isDef ? 'ค่าเริ่มต้น' : 'ตั้งเริ่มต้น'}
                          </button>
                          <button
                            type="button"
                            disabled={group.options.length <= 1}
                            onClick={() => handleRemoveOption(groupIndex, opt.value)}
                            title="ลบตัวเลือกนี้"
                            className="rounded-full p-1 text-yimory-muted transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Add new option row */}
                  <div className="flex flex-wrap items-center gap-2">
                    {isColor && (
                      <label
                        title="เลือกสีสำหรับแสดงพรีวิว"
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-yimory-border bg-white px-2.5 py-2 text-xs text-yimory-muted"
                      >
                        <input
                          type="color"
                          value={draftColor}
                          onChange={(e) =>
                            setNewOptionColors((prev) => ({
                              ...prev,
                              [group.key]: e.target.value,
                            }))
                          }
                          className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span>สี</span>
                      </label>
                    )}
                    <input
                      type="text"
                      value={draftLabel}
                      onChange={(e) =>
                        setNewOptionLabels((prev) => ({
                          ...prev,
                          [group.key]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddOptionToGroup(groupIndex);
                        }
                      }}
                      placeholder={
                        isColor
                          ? 'เพิ่มสีใหม่ เช่น เหลืองพาสเทลอ่อน'
                          : `เพิ่ม${group.label}ใหม่ เช่น 12x16 นิ้ว`
                      }
                      className="input-minimal flex-1 bg-white py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={!draftLabel.trim()}
                      onClick={() => handleAddOptionToGroup(groupIndex)}
                      className="btn-secondary shrink-0 px-4 py-2 text-sm"
                    >
                      <Plus className="h-4 w-4" />
                      เพิ่ม
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add brand-new variant group */}
          {!showAddGroup ? (
            <button
              type="button"
              onClick={() => setShowAddGroup(true)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-yimory-coral hover:underline"
            >
              <Plus className="h-4 w-4" />
              เพิ่มหัวข้อตัวเลือกใหม่ (เช่น กล่องของขวัญ, ชนิดกระจก)
            </button>
          ) : (
            <div className="space-y-3 rounded-2xl border border-dashed border-yimory-coral/50 bg-yimory-coral-soft/30 p-4">
              <p className="text-sm font-semibold text-yimory-brown">เพิ่มหัวข้อตัวเลือกใหม่</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={newGroupLabel}
                  onChange={(e) => setNewGroupLabel(e.target.value)}
                  placeholder="ชื่อหัวข้อ เช่น กล่องของขวัญ"
                  className="input-minimal bg-white py-2 text-sm"
                />
                <input
                  type="text"
                  value={newGroupFirstOpt}
                  onChange={(e) => setNewGroupFirstOpt(e.target.value)}
                  placeholder="ตัวเลือกแรก เช่น ไม่รับกล่อง"
                  className="input-minimal bg-white py-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-yimory-ink">
                  <input
                    type="checkbox"
                    checked={newGroupIsColor}
                    onChange={(e) => setNewGroupIsColor(e.target.checked)}
                    className="h-4 w-4 rounded accent-yimory-coral"
                  />
                  <span>หัวข้อนี้เป็นตัวเลือกสี (มีวงกลมสี)</span>
                  {newGroupIsColor && (
                    <input
                      type="color"
                      value={newGroupFirstColor}
                      onChange={(e) => setNewGroupFirstColor(e.target.value)}
                      className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0"
                    />
                  )}
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddGroup(false)}
                    className="btn-secondary px-3 py-1.5 text-xs"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={handleAddNewGroup}
                    className="btn-primary px-4 py-1.5 text-xs"
                  >
                    เพิ่มหัวข้อ
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-yimory-border bg-yimory-bg/60 px-5 py-4">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="btn-secondary"
          >
            ปิด
          </button>
          <button
            type="button"
            disabled={saving || !selectedProduct}
            onClick={() => void handleSave()}
            className="btn-primary"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                กำลังบันทึก...
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                บันทึกตัวเลือกสินค้า
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
