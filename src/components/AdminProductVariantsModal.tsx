import {
  Archive,
  Check,
  Eye,
  Loader2,
  PackagePlus,
  Plus,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  createAdminProduct,
  fetchAdminProducts,
  updateAdminProduct,
} from '../lib/api';
import {
  buildPairPricingTable,
  isUnlimitedPairProduct,
  resolveProductBasePrice,
  resolveProductPairPricing,
} from '../lib/pairPricing';
import {
  getDefaultFeaturesForLayout,
  resolveProductFeatures,
  type ResolvedProductFeatures,
} from '../lib/productFeatures';
import type { PairPricingConfig, Product, ProductVariantDef } from '../types/domain';
import { WarmSelect } from './WarmSelect';

const FEATURE_TOGGLE_ITEMS: Array<{
  key: keyof ResolvedProductFeatures;
  label: string;
  desc: string;
}> = [
  {
    key: 'allowText',
    label: 'เขียนข้อความบนรูป / กรอบ (ไม่บังคับ)',
    desc: 'เปิดช่องให้ลูกค้าพิมพ์ชื่อหรือข้อความสั้น ๆ บนชิ้นงาน',
  },
  {
    key: 'allowBackgroundColor',
    label: 'เปลี่ยนสีพื้นหลัง',
    desc: 'ให้ลูกค้าเลือกโทนสีพื้นหลังของกรอบได้เอง',
  },
  {
    key: 'allowDecoration',
    label: 'สัญลักษณ์ตกแต่งข้างชื่อ',
    desc: 'เลือกหัวใจหรือสัญลักษณ์ประดับข้างข้อความ',
  },
  {
    key: 'allowDateField',
    label: 'กรอกวันเกิด / วันที่สำคัญ',
    desc: 'แสดงปฏิทินเลือกวันที่ใต้รูปหลัก',
  },
  {
    key: 'allowEditSlotLabels',
    label: 'แก้ป้ายชื่อเดือน / ช่อง (สินค้าหลายช่อง)',
    desc: 'ให้ลูกค้าเปลี่ยนข้อความใต้แต่ละช่อง เช่น 1–2 ขวบ',
  },
  {
    key: 'allowCustomerNote',
    label: 'ช่องหมายเหตุถึงร้าน',
    desc: 'เปิดช่องฝากข้อความเพิ่มเติมถึงทีมออกแบบ',
  },
];

interface AdminProductVariantsModalProps {
  jwt: string;
  products: Product[];
  onClose: () => void;
  onUpdated: (updatedProduct: Product) => void;
  onCreated?: (createdProduct: Product) => void;
}

type ModalMode = 'edit' | 'create';
type NewLayoutType =
  | 'single_canvas'
  | 'grid'
  | 'unlimited_pairs'
  | 'grid_ring'
  | 'clock_ring';

const LAYOUT_TYPE_OPTIONS: Array<{
  value: NewLayoutType;
  label: string;
  desc: string;
}> = [
  {
    value: 'single_canvas',
    label: 'รูปเดี่ยว 1 รูป',
    desc: 'เหมาะกับกรอบรูปเดี่ยว รูปสัตว์เลี้ยง หรือโปสเตอร์ 1 ช่อง',
  },
  {
    value: 'grid',
    label: 'ตารางหลายรูป (กำหนดจำนวนช่องเอง)',
    desc: 'เลือกได้ 2–24 รูป เช่น แม่เหล็ก 4 ชิ้น หรือกรอบคอลลาจ 6 รูป',
  },
  {
    value: 'unlimited_pairs',
    label: 'เพิ่มรูปเป็นคู่ไม่จำกัด (ตั้งราคาขั้นบันได)',
    desc: 'ลูกค้าเพิ่มคู่ได้เรื่อย ๆ พร้อมระบบคำนวณส่วนลดอัตโนมัติ',
  },
  {
    value: 'grid_ring',
    label: 'กรอบ 12 เดือน (วงล้อม 12 + รูปกลาง 1)',
    desc: 'ผังกรอบความทรงจำ 13 ช่องพร้อมชื่อและข้อความตรงกลาง',
  },
  {
    value: 'clock_ring',
    label: 'กรอบนาฬิกา 12 ตำแหน่ง',
    desc: 'ช่องรูปวงกลม 12 ตำแหน่งรอบหน้าปัดนาฬิกา',
  },
];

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

function parseNonNegativeInt(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 0;
  return parseInt(digits, 10) || 0;
}

function parseSignedInt(raw: string): number {
  const cleaned = raw.trim().replace(/[^0-9-]/g, '');
  if (!cleaned || cleaned === '-') return 0;
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : 0;
}

export function AdminProductVariantsModal({
  jwt,
  products,
  onClose,
  onUpdated,
  onCreated,
}: AdminProductVariantsModalProps) {
  const [mode, setMode] = useState<ModalMode>('edit');
  const [allProducts, setAllProducts] = useState<Product[]>(products);
  const [loadingAll, setLoadingAll] = useState(false);

  // Edit mode state
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id ?? '');
  const [draftName, setDraftName] = useState<string>('');
  const [draftBasePrice, setDraftBasePrice] = useState<string>('450');
  const [draftSkuCode, setDraftSkuCode] = useState<string>('');
  const [draftIsActive, setDraftIsActive] = useState<boolean>(true);
  const [draftPairPricing, setDraftPairPricing] = useState<PairPricingConfig>({
    firstPairPrice: 99,
    secondPairPrice: 189,
    extraPairStep: 80,
  });
  const [draftVariants, setDraftVariants] = useState<ProductVariantDef[]>([]);
  const [draftFeatures, setDraftFeatures] = useState<ResolvedProductFeatures>(() =>
    getDefaultFeaturesForLayout('single_canvas'),
  );
  const [newOptionLabels, setNewOptionLabels] = useState<Record<string, string>>({});
  const [newOptionColors, setNewOptionColors] = useState<Record<string, string>>({});
  const [newOptionPrices, setNewOptionPrices] = useState<Record<string, string>>({});

  // Add new variant group inside Edit mode
  const [showAddGroup, setShowAddGroup] = useState(false);
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [newGroupFirstOpt, setNewGroupFirstOpt] = useState('');
  const [newGroupIsColor, setNewGroupIsColor] = useState(false);
  const [newGroupFirstColor, setNewGroupFirstColor] = useState('#F6EFE6');

  // Create new product state
  const [createName, setCreateName] = useState('');
  const [createBasePrice, setCreateBasePrice] = useState('390');
  const [createSkuCode, setCreateSkuCode] = useState('');
  const [createLayoutType, setCreateLayoutType] = useState<NewLayoutType>('single_canvas');
  const [createSlotCount, setCreateSlotCount] = useState('4');
  const [createPairFirst, setCreatePairFirst] = useState('99');
  const [createPairSecond, setCreatePairSecond] = useState('189');
  const [createPairStep, setCreatePairStep] = useState('80');
  const [createIncludeFrameColors, setCreateIncludeFrameColors] = useState(true);
  const [createFeatures, setCreateFeatures] = useState<ResolvedProductFeatures>(() =>
    getDefaultFeaturesForLayout('single_canvas'),
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Load full catalog including archived/inactive products so admin can reactivate them too
  useEffect(() => {
    let active = true;
    setLoadingAll(true);
    fetchAdminProducts(jwt, { includeInactive: true })
      .then((res) => {
        if (!active) return;
        setAllProducts(res.products);
        if (!selectedProductId && res.products[0]) {
          setSelectedProductId(res.products[0].id);
        }
      })
      .catch(() => {
        // fallback to props.products
      })
      .finally(() => {
        if (active) setLoadingAll(false);
      });
    return () => {
      active = false;
    };
  }, [jwt]);

  const selectedProduct =
    allProducts.find((p) => p.id === selectedProductId) ?? allProducts[0] ?? null;

  const isSelectedUnlimitedPairs = isUnlimitedPairProduct(selectedProduct);

  useEffect(() => {
    if (!selectedProduct) return;
    const defaultSkuMap: Record<string, string> = {
      'frame-12m': '12FYF',
      'frame-clock-12m': '12CLF',
      'frame-pet-1slot': '01PTF',
      'frame-4x6-pair': '46WF',
    };
    setDraftName(selectedProduct.name);
    setDraftBasePrice(String(resolveProductBasePrice(selectedProduct)));
    setDraftSkuCode(
      selectedProduct.layout_config?.skuCode ?? defaultSkuMap[selectedProduct.slug] ?? '',
    );
    setDraftIsActive(selectedProduct.is_active !== false);
    setDraftPairPricing(resolveProductPairPricing(selectedProduct));
    setDraftFeatures(resolveProductFeatures(selectedProduct));
    setDraftVariants(
      (selectedProduct.variants ?? []).map((g) => ({
        ...g,
        options: (g.options ?? []).map((o) => ({ ...o })),
      })),
    );
    setNewOptionLabels({});
    setNewOptionColors({});
    setNewOptionPrices({});
    setError(null);
    setSavedNotice(null);
  }, [selectedProduct?.id]);

  const editPairPreview = useMemo(
    () => buildPairPricingTable(6, draftPairPricing),
    [draftPairPricing],
  );

  const createPairPreview = useMemo(
    () =>
      buildPairPricingTable(4, {
        firstPairPrice: parseNonNegativeInt(createPairFirst),
        secondPairPrice: parseNonNegativeInt(createPairSecond),
        extraPairStep: parseNonNegativeInt(createPairStep),
      }),
    [createPairFirst, createPairSecond, createPairStep],
  );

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
    const delta = parseSignedInt(newOptionPrices[group.key] ?? '');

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
                  ...(delta !== 0 ? { priceDelta: delta } : {}),
                },
              ],
            }
          : g,
      ),
    );
    setNewOptionLabels((prev) => ({ ...prev, [group.key]: '' }));
    setNewOptionPrices((prev) => ({ ...prev, [group.key]: '' }));
    setSavedNotice(null);
  };

  const handleUpdateOptionPriceDelta = (
    groupIndex: number,
    optValue: string,
    rawDelta: string,
  ) => {
    const delta = parseSignedInt(rawDelta);
    setDraftVariants((prev) =>
      prev.map((g, i) =>
        i === groupIndex
          ? {
              ...g,
              options: g.options.map((o) =>
                o.value === optValue
                  ? { ...o, priceDelta: delta !== 0 ? delta : undefined }
                  : o,
              ),
            }
          : g,
      ),
    );
    setSavedNotice(null);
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
    setSavedNotice(null);
  };

  const handleSetDefault = (groupIndex: number, optValue: string) => {
    setDraftVariants((prev) =>
      prev.map((g, i) => (i === groupIndex ? { ...g, default: optValue } : g)),
    );
    setSavedNotice(null);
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
    setSavedNotice(null);
  };

  const handleSaveEdit = async () => {
    if (!selectedProduct) return;
    if (!draftName.trim()) {
      setError('กรุณากรอกชื่อสินค้า');
      return;
    }
    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const { product } = await updateAdminProduct(jwt, {
        productId: selectedProduct.id,
        name: draftName.trim(),
        basePrice: isSelectedUnlimitedPairs
          ? draftPairPricing.firstPairPrice
          : parseNonNegativeInt(draftBasePrice),
        skuCode: draftSkuCode,
        isActive: draftIsActive,
        ...(isSelectedUnlimitedPairs ? { pairPricing: draftPairPricing } : {}),
        features: draftFeatures,
        variants: draftVariants,
      });

      setAllProducts((prev) => prev.map((p) => (p.id === product.id ? product : p)));
      onUpdated(product);
      setSavedNotice('บันทึกชื่อสินค้า ราคา และตัวเลือกเรียบร้อยแล้ว!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลสินค้าได้');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateProduct = async () => {
    const trimmedName = createName.trim();
    if (!trimmedName) {
      setError('กรุณากรอกชื่อสินค้าใหม่');
      return;
    }

    const isPairs = createLayoutType === 'unlimited_pairs';
    const pairPricing: PairPricingConfig | undefined = isPairs
      ? {
          firstPairPrice: parseNonNegativeInt(createPairFirst),
          secondPairPrice: parseNonNegativeInt(createPairSecond),
          extraPairStep: parseNonNegativeInt(createPairStep),
        }
      : undefined;

    const basePrice = isPairs
      ? pairPricing!.firstPairPrice
      : parseNonNegativeInt(createBasePrice);

    const initialVariants: ProductVariantDef[] = createIncludeFrameColors
      ? [
          {
            key: 'frame_color',
            label: 'สีกรอบ',
            default: 'white',
            options: [
              { value: 'white', label: 'สีขาว', colorHex: '#FFFFFF' },
              { value: 'natural_wood', label: 'สีไม้ธรรมชาติ', colorHex: '#D8BE9E' },
            ],
          },
        ]
      : [];

    setSaving(true);
    setError(null);
    setSavedNotice(null);
    try {
      const { product } = await createAdminProduct(jwt, {
        name: trimmedName,
        basePrice,
        skuCode: createSkuCode.trim() || undefined,
        layoutType: createLayoutType,
        slotCount:
          createLayoutType === 'grid'
            ? Math.min(24, Math.max(2, parseNonNegativeInt(createSlotCount) || 4))
            : undefined,
        pairPricing,
        features: createFeatures,
        variants: initialVariants,
      });

      setAllProducts((prev) => [...prev, product]);
      onCreated?.(product);
      setSelectedProductId(product.id);
      setCreateName('');
      setCreateSkuCode('');
      setMode('edit');
      setSavedNotice(`เพิ่มสินค้า “${product.name}” เรียบร้อยแล้ว! พร้อมใช้ในหน้าสร้างออเดอร์และสรุปยอดทันที`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างสินค้าใหม่ได้');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-yimory-ink/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={saving ? undefined : onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-yimory-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Tag className="h-5 w-5 text-yimory-coral" />
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-yimory-ink">
                จัดการสินค้า ราคา และตัวเลือก
              </h2>
              <p className="text-xs text-yimory-muted">
                เพิ่มสินค้าใหม่ แก้ไขราคาขาย และตัวเลือกได้เอง มีผลทันทีทุกหน้า
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-full p-2 text-yimory-muted hover:bg-yimory-sand"
            aria-label="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="border-b border-yimory-border bg-yimory-bg/60 px-5 py-3">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-yimory-sand/75 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('edit');
                setError(null);
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs sm:text-sm font-semibold transition ${
                mode === 'edit'
                  ? 'bg-white text-yimory-ink shadow-sm'
                  : 'text-yimory-muted hover:text-yimory-ink'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              แก้ไขสินค้า & ราคา ({allProducts.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setError(null);
                setSavedNotice(null);
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs sm:text-sm font-semibold transition ${
                mode === 'create'
                  ? 'bg-yimory-coral text-white shadow-sm'
                  : 'text-yimory-muted hover:text-yimory-ink'
              }`}
            >
              <PackagePlus className="h-4 w-4" />
              เพิ่มสินค้าใหม่
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              {error}
            </div>
          )}

          {savedNotice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800">
              <Check className="h-4 w-4 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}

          {mode === 'create' ? (
            /* ============================================================
               MODE 2: CREATE NEW PRODUCT
               ============================================================ */
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-yimory-ink">
                  ชื่อสินค้าใหม่ <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="เช่น แม่เหล็กรูปถ่าย 4 ชิ้น, กรอบตั้งโต๊ะ 6×8 นิ้ว"
                  className="input-minimal text-base sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-yimory-ink">
                    {createLayoutType === 'unlimited_pairs'
                      ? 'ราคา 1 คู่ / 2 กรอบ (บาท)'
                      : 'ราคาขายเริ่มต้น (บาท)'}{' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-yimory-muted">
                      ฿
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={createLayoutType === 'unlimited_pairs' ? createPairFirst : createBasePrice}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/\D/g, '');
                        if (createLayoutType === 'unlimited_pairs') {
                          setCreatePairFirst(cleaned);
                        } else {
                          setCreateBasePrice(cleaned);
                        }
                      }}
                      placeholder="390"
                      className="input-minimal pl-8 font-semibold tabular-nums text-base sm:text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-yimory-ink">
                    รหัสย่อสินค้า (SKU Prefix · ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    maxLength={12}
                    value={createSkuCode}
                    onChange={(e) =>
                      setCreateSkuCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="เช่น MAG04, 68WF"
                    className="input-minimal font-mono uppercase text-base sm:text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-yimory-ink">
                  รูปแบบช่องอัปโหลดรูปภาพของลูกค้า
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {LAYOUT_TYPE_OPTIONS.map((opt) => {
                    const active = createLayoutType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setCreateLayoutType(opt.value);
                          setCreateFeatures(getDefaultFeaturesForLayout(opt.value));
                        }}
                        className={`rounded-2xl border p-3.5 text-left transition ${
                          active
                            ? 'border-yimory-coral bg-yimory-coral-soft/50 ring-1 ring-yimory-coral/25'
                            : 'border-yimory-border bg-white hover:border-yimory-coral/50'
                        }`}
                      >
                        <div className="text-sm font-semibold text-yimory-ink">{opt.label}</div>
                        <div className="mt-0.5 text-xs text-yimory-muted">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {createLayoutType === 'grid' && (
                <div className="rounded-2xl border border-yimory-border bg-yimory-bg/60 p-4">
                  <label className="mb-1.5 block text-sm font-semibold text-yimory-ink">
                    จำนวนช่องรูปภาพ (2–24 รูป)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[2, 3, 4, 6, 9, 12].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCreateSlotCount(String(n))}
                        className={`min-h-[38px] rounded-full border px-3.5 text-xs font-semibold transition ${
                          createSlotCount === String(n)
                            ? 'border-yimory-coral bg-yimory-coral text-white'
                            : 'border-yimory-border bg-white text-yimory-ink'
                        }`}
                      >
                        {n} รูป
                      </button>
                    ))}
                    <input
                      type="text"
                      inputMode="numeric"
                      value={createSlotCount}
                      onChange={(e) => setCreateSlotCount(e.target.value.replace(/\D/g, ''))}
                      className="input-minimal w-20 bg-white py-2 text-center font-semibold tabular-nums"
                      aria-label="กำหนดจำนวนช่องรูปเอง"
                    />
                  </div>
                </div>
              )}

              {createLayoutType === 'unlimited_pairs' && (
                <div className="space-y-3 rounded-2xl border border-yimory-coral/35 bg-yimory-coral-soft/35 p-4">
                  <p className="text-sm font-semibold text-yimory-brown">
                    ตั้งค่าราคาขั้นบันไดแบบคู่ (ยิ่งซื้อเยอะ ยิ่งประหยัด)
                  </p>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-yimory-muted">
                        1 คู่ (2 กรอบ)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={createPairFirst}
                        onChange={(e) => setCreatePairFirst(e.target.value.replace(/\D/g, ''))}
                        className="input-minimal bg-white py-2 text-center font-semibold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-yimory-muted">
                        2 คู่ (4 กรอบ)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={createPairSecond}
                        onChange={(e) => setCreatePairSecond(e.target.value.replace(/\D/g, ''))}
                        className="input-minimal bg-white py-2 text-center font-semibold tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-yimory-muted">
                        คู่ที่ 3+ เพิ่ม/คู่
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={createPairStep}
                        onChange={(e) => setCreatePairStep(e.target.value.replace(/\D/g, ''))}
                        className="input-minimal bg-white py-2 text-center font-semibold tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {createPairPreview.map((r) => (
                      <span
                        key={r.pairs}
                        className="rounded-full bg-white px-2.5 py-1 font-medium text-yimory-ink shadow-sm tabular-nums"
                      >
                        {r.pairs} คู่ ({r.frames} กรอบ): <strong>฿{r.promoPrice.toLocaleString('th-TH')}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-yimory-border bg-yimory-bg/60 p-3.5 text-sm text-yimory-ink">
                <input
                  type="checkbox"
                  checked={createIncludeFrameColors}
                  onChange={(e) => setCreateIncludeFrameColors(e.target.checked)}
                  className="h-4 w-4 rounded accent-yimory-coral"
                />
                <span>สร้างตัวเลือกสีกรอบเริ่มต้น (สีขาว / สีไม้ธรรมชาติ) ให้ด้วย</span>
              </label>

              {/* Feature Toggles for New Product */}
              <div className="space-y-2.5 rounded-2xl border border-yimory-border bg-yimory-bg/60 p-4">
                <div>
                  <h3 className="text-sm font-semibold text-yimory-brown">
                    ฟังก์ชันหน้าลูกค้าสำหรับสินค้านี้
                  </h3>
                  <p className="text-xs text-yimory-muted">
                    ติ๊กเปิดเฉพาะฟังก์ชันที่ต้องการให้ลูกค้าปรับแต่งได้
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {FEATURE_TOGGLE_ITEMS.map((item) => (
                    <label
                      key={`create-feat-${item.key}`}
                      className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-yimory-border bg-white p-2.5 text-xs transition hover:border-yimory-coral/50"
                    >
                      <input
                        type="checkbox"
                        checked={createFeatures[item.key]}
                        onChange={(e) =>
                          setCreateFeatures((prev) => ({
                            ...prev,
                            [item.key]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-yimory-coral"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-yimory-ink">{item.label}</span>
                        <span className="block text-[11px] text-yimory-muted">{item.desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* ============================================================
               MODE 1: EDIT EXISTING PRODUCT, PRICES & VARIANTS
               ============================================================ */
            <>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-sm font-semibold text-yimory-ink">
                    เลือกสินค้าที่ต้องการแก้ไข
                  </label>
                  {loadingAll && (
                    <span className="inline-flex items-center gap-1 text-xs text-yimory-muted">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      กำลังโหลด...
                    </span>
                  )}
                </div>
                <WarmSelect
                  value={selectedProduct?.id ?? ''}
                  onChange={(val) => setSelectedProductId(val)}
                  title="เลือกสินค้าที่ต้องการแก้ไข"
                  placeholder="เลือกสินค้า..."
                  options={allProducts.map((p) => ({
                    value: p.id,
                    label: `${p.is_active === false ? '[ซ่อนอยู่] ' : ''}${p.name}`,
                    badge: `฿${resolveProductBasePrice(p).toLocaleString('th-TH')}`,
                    sublabel: p.layout_config?.skuCode
                      ? `SKU: ${p.layout_config.skuCode}`
                      : undefined,
                  }))}
                />
              </div>

              {selectedProduct && (
                <>
                  {/* Product Name, Base Price, SKU, Status */}
                  <div className="space-y-3.5 rounded-2xl border border-yimory-border bg-yimory-bg/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-yimory-brown">
                        ข้อมูลหลักและราคาขาย
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setDraftIsActive((v) => !v);
                          setSavedNotice(null);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          draftIsActive
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {draftIsActive ? (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            เปิดขายอยู่
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            ซ่อนจากหน้าสร้างงาน
                          </>
                        )}
                      </button>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                        ชื่อสินค้า
                      </label>
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => {
                          setDraftName(e.target.value);
                          setSavedNotice(null);
                        }}
                        className="input-minimal bg-white text-base sm:text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                          {isSelectedUnlimitedPairs
                            ? 'ราคา 1 คู่ / 2 กรอบ (บาท)'
                            : 'ราคาขายเริ่มต้น (บาท)'}
                        </label>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-yimory-muted">
                            ฿
                          </span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={
                              isSelectedUnlimitedPairs
                                ? String(draftPairPricing.firstPairPrice)
                                : draftBasePrice
                            }
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/\D/g, '');
                              if (isSelectedUnlimitedPairs) {
                                const v = parseNonNegativeInt(cleaned);
                                setDraftPairPricing((prev) => ({ ...prev, firstPairPrice: v }));
                                setDraftBasePrice(String(v));
                              } else {
                                setDraftBasePrice(cleaned);
                              }
                              setSavedNotice(null);
                            }}
                            className="input-minimal bg-white pl-8 font-bold tabular-nums text-base sm:text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                          รหัสย่อสินค้า (SKU Prefix)
                        </label>
                        <input
                          type="text"
                          maxLength={12}
                          value={draftSkuCode}
                          onChange={(e) => {
                            setDraftSkuCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                            setSavedNotice(null);
                          }}
                          placeholder="เช่น 12FYF, 46WF"
                          className="input-minimal bg-white font-mono uppercase text-base sm:text-sm"
                        />
                        <p className="mt-1 text-[11px] text-yimory-muted">
                          ตัวอย่างรหัสออเดอร์:{' '}
                          <span className="font-mono font-semibold text-yimory-ink">
                            2612{draftSkuCode || 'SKU'}W-0001
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Tiered Pair Pricing Editor (for unlimited_pairs products like 4x6) */}
                    {isSelectedUnlimitedPairs && (
                      <div className="space-y-3 rounded-2xl border border-yimory-coral/35 bg-white p-3.5">
                        <p className="text-xs font-semibold text-yimory-brown">
                          ตั้งค่าราคาขั้นบันไดต่อคู่ (มีผลทั้งหน้าแอดมินและหน้าลูกค้าอัปโหลด)
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-yimory-muted">
                              1 คู่ (2 กรอบ)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={String(draftPairPricing.firstPairPrice)}
                              onChange={(e) => {
                                const v = parseNonNegativeInt(e.target.value);
                                setDraftPairPricing((prev) => ({ ...prev, firstPairPrice: v }));
                                setDraftBasePrice(String(v));
                                setSavedNotice(null);
                              }}
                              className="input-minimal py-2 text-center font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-yimory-muted">
                              2 คู่ (4 กรอบ)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={String(draftPairPricing.secondPairPrice)}
                              onChange={(e) => {
                                const v = parseNonNegativeInt(e.target.value);
                                setDraftPairPricing((prev) => ({ ...prev, secondPairPrice: v }));
                                setSavedNotice(null);
                              }}
                              className="input-minimal py-2 text-center font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-medium text-yimory-muted">
                              คู่ที่ 3+ เพิ่ม/คู่
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={String(draftPairPricing.extraPairStep)}
                              onChange={(e) => {
                                const v = parseNonNegativeInt(e.target.value);
                                setDraftPairPricing((prev) => ({ ...prev, extraPairStep: v }));
                                setSavedNotice(null);
                              }}
                              className="input-minimal py-2 text-center font-bold tabular-nums"
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          {editPairPreview.map((r) => (
                            <span
                              key={r.pairs}
                              className="rounded-full bg-yimory-bg px-2.5 py-1 text-yimory-ink tabular-nums"
                            >
                              {r.pairs} คู่ ({r.frames} กรอบ):{' '}
                              <strong className="text-yimory-coral">
                                ฿{r.promoPrice.toLocaleString('th-TH')}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Per-Product Customer Feature Controls */}
                  <div className="space-y-2.5 rounded-2xl border border-yimory-border bg-yimory-bg/60 p-4">
                    <div>
                      <h3 className="text-sm font-semibold text-yimory-brown">
                        ฟังก์ชันหน้าลูกค้าสำหรับสินค้านี้
                      </h3>
                      <p className="text-xs text-yimory-muted">
                        คุมได้ทันทีว่าสินค้านี้ให้ลูกค้าเขียนข้อความ เปลี่ยนสีพื้นหลัง หรือแก้ชื่อเดือนได้หรือไม่
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {FEATURE_TOGGLE_ITEMS.map((item) => (
                        <label
                          key={`edit-feat-${item.key}`}
                          className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-yimory-border bg-white p-2.5 text-xs transition hover:border-yimory-coral/50"
                        >
                          <input
                            type="checkbox"
                            checked={draftFeatures[item.key]}
                            onChange={(e) => {
                              setDraftFeatures((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }));
                              setSavedNotice(null);
                            }}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded accent-yimory-coral"
                          />
                          <span className="min-w-0">
                            <span className="block font-semibold text-yimory-ink">
                              {item.label}
                            </span>
                            <span className="block text-[11px] text-yimory-muted">
                              {item.desc}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Variant Groups */}
                  <div className="space-y-4">
                    {draftVariants.map((group, groupIndex) => {
                      const isColor = isColorVariantGroup(group.key);
                      const draftLabel = newOptionLabels[group.key] ?? '';
                      const draftColor = newOptionColors[group.key] ?? '#F6EFE6';
                      const draftDelta = newOptionPrices[group.key] ?? '';

                      return (
                        <div
                          key={group.key}
                          className="rounded-2xl border border-yimory-border bg-yimory-bg/60 p-4"
                        >
                          <div className="mb-3 flex items-center justify-between gap-2">
                            <h3 className="text-sm sm:text-base font-semibold text-yimory-brown">
                              {group.label}{' '}
                              <span className="text-xs font-normal text-yimory-muted">
                                ({group.options.length} ตัวเลือก)
                              </span>
                            </h3>
                          </div>

                          {/* Existing options with optional priceDelta editor */}
                          <div className="mb-3 space-y-2">
                            {group.options.map((opt) => {
                              const isDef = group.default === opt.value;
                              return (
                                <div
                                  key={opt.value}
                                  className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-white px-3 py-2 text-sm ${
                                    isDef
                                      ? 'border-yimory-coral ring-1 ring-yimory-coral/25'
                                      : 'border-yimory-border'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {opt.colorHex && (
                                      <span
                                        className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/15"
                                        style={{ backgroundColor: opt.colorHex }}
                                      />
                                    )}
                                    <span className="font-medium text-yimory-ink truncate">
                                      {opt.label}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <label className="inline-flex items-center gap-1 rounded-lg border border-yimory-border bg-yimory-bg/60 px-2 py-1 text-xs text-yimory-muted">
                                      <span>+฿</span>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        value={opt.priceDelta ? String(opt.priceDelta) : ''}
                                        onChange={(e) =>
                                          handleUpdateOptionPriceDelta(
                                            groupIndex,
                                            opt.value,
                                            e.target.value,
                                          )
                                        }
                                        placeholder="0"
                                        aria-label={`ราคาเพิ่มของ ${opt.label}`}
                                        className="w-12 bg-transparent text-right font-semibold text-yimory-ink tabular-nums focus:outline-none"
                                      />
                                    </label>

                                    <button
                                      type="button"
                                      onClick={() => handleSetDefault(groupIndex, opt.value)}
                                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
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
                                      className="rounded-full p-1.5 text-yimory-muted transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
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
                                  ? 'เพิ่มสีใหม่ เช่น ครีมเบจ'
                                  : `เพิ่ม${group.label}ใหม่ เช่น 12×16 นิ้ว`
                              }
                              className="input-minimal flex-1 bg-white py-2 text-sm min-w-[140px]"
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              value={draftDelta}
                              onChange={(e) =>
                                setNewOptionPrices((prev) => ({
                                  ...prev,
                                  [group.key]: e.target.value,
                                }))
                              }
                              placeholder="+฿0"
                              className="input-minimal w-20 bg-white py-2 text-center text-sm tabular-nums"
                              aria-label="ราคาเพิ่ม (บาท)"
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
                      เพิ่มหัวข้อตัวเลือกใหม่ (เช่น ขนาด, กล่องของขวัญ, ชนิดกระจก)
                    </button>
                  ) : (
                    <div className="space-y-3 rounded-2xl border border-dashed border-yimory-coral/50 bg-yimory-coral-soft/30 p-4">
                      <p className="text-sm font-semibold text-yimory-brown">เพิ่มหัวข้อตัวเลือกใหม่</p>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <input
                          type="text"
                          value={newGroupLabel}
                          onChange={(e) => setNewGroupLabel(e.target.value)}
                          placeholder="ชื่อหัวข้อ เช่น ขนาดกรอบ"
                          className="input-minimal bg-white py-2 text-sm"
                        />
                        <input
                          type="text"
                          value={newGroupFirstOpt}
                          onChange={(e) => setNewGroupFirstOpt(e.target.value)}
                          placeholder="ตัวเลือกแรก เช่น A4 มาตรฐาน"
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
                </>
              )}
            </>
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
          {mode === 'create' ? (
            <button
              type="button"
              disabled={saving || !createName.trim()}
              onClick={() => void handleCreateProduct()}
              className="btn-primary"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังสร้างสินค้า...
                </>
              ) : (
                <>
                  <PackagePlus className="h-4 w-4" />
                  สร้างสินค้าใหม่
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={saving || !selectedProduct}
              onClick={() => void handleSaveEdit()}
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
                  บันทึกสินค้าและราคา
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
