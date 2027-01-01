import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Send,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateFrame4x6Summary,
  isUnlimitedPairProduct,
} from '../lib/pairPricing';
import { getShortProductName, ProductSymbolIcon } from './ProductSymbolIcon';
import { FirstYear12mWizard } from './FirstYear12mWizard';
import { UnlimitedPairWizard } from './UnlimitedPairWizard';
import type {
  CustomerOrderPayload,
  OrderUpload,
  ProductSlot,
} from '../types/domain';

type HubStage = 'items' | 'shipping' | 'review';

function validateThaiPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'กรุณากรอกเบอร์โทรศัพท์ผู้รับ';
  const digits = trimmed.replace(/\D/g, '');
  const normalized =
    digits.startsWith('66') && digits.length >= 11 ? `0${digits.slice(2)}` : digits;
  if (!normalized.startsWith('0')) {
    return 'เบอร์โทรในไทยควรขึ้นต้นด้วย 0 (เช่น 081-234-5678)';
  }
  if (normalized.length < 9 || normalized.length > 10) {
    return 'กรุณาตรวจสอบจำนวนตัวเลขเบอร์โทร (9–10 หลัก)';
  }
  return null;
}

function validateThaiAddress(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'กรุณากรอกที่อยู่จัดส่ง';
  if (trimmed.length < 12) return 'กรุณากรอกที่อยู่ให้ครบถ้วน (บ้านเลขที่ ตำบล/แขวง อำเภอ/เขต จังหวัด)';
  if (!/\b\d{5}\b/.test(trimmed)) {
    return 'กรุณาระบุรหัสไปรษณีย์ 5 หลักในที่อยู่จัดส่ง (เช่น 10110)';
  }
  return null;
}

export interface BundleItemState {
  payload: CustomerOrderPayload;
  selectedVariant: Record<string, string>;
  fieldValues: Record<string, string>;
  uploads: OrderUpload[];
  saveState: 'idle' | 'saving' | 'saved' | 'error';
}

interface CustomerBundleHubProps {
  token: string;
  items: BundleItemState[];
  readOnly: boolean;
  submitting: boolean;
  submitError: string | null;
  swapState: { itemOrderCode: string; slotId: string } | null;
  swapping: boolean;
  shippingValues: {
    shipping_name: string;
    shipping_phone: string;
    shipping_address: string;
  };
  onChangeShipping: (key: 'shipping_name' | 'shipping_phone' | 'shipping_address', val: string) => void;
  onSelectSlot: (itemOrderCode: string, slot: ProductSlot) => void;
  onStartSwap: (itemOrderCode: string, slotId: string) => void;
  onCancelSwap: () => void;
  onChangeVariant: (itemOrderCode: string, key: string, value: string) => void;
  onChangeVariantsBatch: (itemOrderCode: string, updates: Record<string, string>) => void;
  onChangeField: (itemOrderCode: string, key: string, value: string) => void;
  onChangeFieldsBatch: (itemOrderCode: string, updates: Record<string, string>) => void;
  onRetrySave: (itemOrderCode: string) => void;
  onSlotsExpanded: (itemOrderCode: string, nextSlots: ProductSlot[]) => void;
  onBatchUploaded: (itemOrderCode: string, newUploads: OrderUpload[]) => void;
  onUploadDeleted: (itemOrderCode: string, slotId: string) => void;
  onClearedAllUploads: (itemOrderCode: string) => void;
  onConfirmSubmitBundle: (allowIncomplete: boolean) => void;
  addingItem?: boolean;
  onAddMoreItem?: (productId?: string) => Promise<void>;
}

function getItemCompletionStatus(item: BundleItemState): {
  isComplete: boolean;
  uploadCount: number;
  requiredCount: number;
  progressText: string;
  missingFieldLabels: string[];
} {
  const { product, slots, fields } = item.payload;
  const uploadCount = item.uploads.length;
  const isUnlim = isUnlimitedPairProduct(product);

  const missingFieldLabels = fields
    .filter((f) => f.is_required && !(item.fieldValues[f.field_key] ?? '').trim())
    .map((f) => f.label_th);

  if (isUnlim) {
    const summary = calculateFrame4x6Summary(uploadCount, product);
    return {
      isComplete: uploadCount >= 2 && missingFieldLabels.length === 0,
      uploadCount,
      requiredCount: 2,
      progressText:
        uploadCount > 0
          ? `${uploadCount} รูป (${summary.billablePairs} คู่)`
          : 'ยังไม่ใส่รูป',
      missingFieldLabels,
    };
  }

  const reqSlots = slots.filter((s) => s.is_required);
  const uploadedIds = new Set(item.uploads.map((u) => u.slot_id));
  const uploadedReq = reqSlots.filter((s) => uploadedIds.has(s.id)).length;
  return {
    isComplete:
      uploadedReq >= reqSlots.length &&
      reqSlots.length > 0 &&
      missingFieldLabels.length === 0,
    uploadCount,
    requiredCount: reqSlots.length,
    progressText: `${uploadedReq}/${reqSlots.length} รูป`,
    missingFieldLabels,
  };
}

export function CustomerBundleHub({
  token,
  items,
  readOnly,
  submitting,
  submitError,
  swapState,
  swapping,
  shippingValues,
  onChangeShipping,
  onSelectSlot,
  onStartSwap,
  onCancelSwap,
  onChangeVariant,
  onChangeVariantsBatch,
  onChangeField,
  onChangeFieldsBatch,
  onRetrySave,
  onSlotsExpanded,
  onBatchUploaded,
  onUploadDeleted,
  onClearedAllUploads,
  onConfirmSubmitBundle,
  addingItem = false,
  onAddMoreItem,
}: CustomerBundleHubProps) {
  const [stage, setStage] = useState<HubStage>(readOnly ? 'review' : 'items');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [shippingErrors, setShippingErrors] = useState<{
    shipping_name?: string;
    shipping_phone?: string;
    shipping_address?: string;
  }>({});
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [incompleteOpen, setIncompleteOpen] = useState(false);

  const itemStats = useMemo(() => items.map((it) => getItemCompletionStatus(it)), [items]);
  const completedItemCount = itemStats.filter((s) => s.isComplete).length;
  const totalUploadedPhotos = items.reduce((sum, it) => sum + it.uploads.length, 0);
  const allItemsComplete = completedItemCount === items.length && items.length > 0;

  const isShippingComplete =
    Boolean(shippingValues.shipping_name.trim()) &&
    !validateThaiPhone(shippingValues.shipping_phone) &&
    !validateThaiAddress(shippingValues.shipping_address);

  const openItemEditor = (idx: number) => {
    setEditingIndex(idx);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeItemEditor = () => {
    setEditingIndex(null);
    onCancelSwap();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNextFromShipping = () => {
    const errs: typeof shippingErrors = {};
    if (!shippingValues.shipping_name.trim()) {
      errs.shipping_name = 'กรุณากรอกชื่อ-นามสกุลผู้รับพัสดุ';
    }
    const phoneErr = validateThaiPhone(shippingValues.shipping_phone);
    if (phoneErr) errs.shipping_phone = phoneErr;
    const addrErr = validateThaiAddress(shippingValues.shipping_address);
    if (addrErr) errs.shipping_address = addrErr;

    setShippingErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      window.setTimeout(() => {
        const el = document.getElementById(`bundle-field-${firstKey}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus();
      }, 60);
      return;
    }

    setStage('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleTriggerSubmit = () => {
    setReviewError(null);
    if (readOnly || submitting) return;

    if (totalUploadedPhotos === 0) {
      setReviewError('กรุณาอัปโหลดรูปภาพอย่างน้อย 1 รูปก่อนกดยืนยันส่งงานค่ะ');
      return;
    }

    // Check required text fields across all items
    for (let i = 0; i < items.length; i++) {
      if (itemStats[i].missingFieldLabels.length > 0) {
        setReviewError(
          `ชิ้นที่ ${i + 1} (${getShortProductName(items[i].payload.product.name)}) ยังขาดข้อมูล: ${itemStats[i].missingFieldLabels.join(', ')}`,
        );
        return;
      }
    }

    if (!isShippingComplete) {
      setStage('shipping');
      return;
    }

    if (!allItemsComplete) {
      setIncompleteOpen(true);
      return;
    }

    onConfirmSubmitBundle(false);
  };

  // =========================================================================
  // FOCUSED ITEM EDITOR VIEW (Editing Item X inside the multi-item bundle)
  // =========================================================================
  if (editingIndex !== null && items[editingIndex]) {
    const activeItem = items[editingIndex];
    const activeCode = activeItem.payload.order.order_code;
    const activeProduct = activeItem.payload.product;
    const isUnlim = isUnlimitedPairProduct(activeProduct);
    const uploadsBySlotId = new Map(activeItem.uploads.map((u) => [u.slot_id, u]));
    const dupHashes = (() => {
      const counts = new Map<string, number>();
      for (const u of activeItem.uploads) {
        counts.set(u.file_hash, (counts.get(u.file_hash) ?? 0) + 1);
      }
      const set = new Set<string>();
      for (const [h, c] of counts) if (c > 1) set.add(h);
      return set;
    })();
    const customLabel = activeItem.fieldValues._bundle_label?.trim();

    return (
      <div className="space-y-4">
        {/* Sticky Bundle Return Bar + Quick Sibling Item Switcher */}
        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-3 shadow-sm space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={closeItemEditor}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-[#FAF9F7] px-3.5 text-xs font-bold text-[#302D2B] transition hover:bg-[#F0EDE8]"
            >
              <ArrowLeft className="h-4 w-4" />
              กลับหน้ารวมชิ้นงาน ({completedItemCount}/{items.length})
            </button>
            <span className="rounded-full bg-[#FDF6F4] px-2.5 py-1 text-xs font-bold text-[#C65137]">
              ชิ้นที่ {editingIndex + 1} / {items.length}
            </span>
          </div>

          {/* Quick switch pills between items */}
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {items.map((it, idx) => {
              const st = itemStats[idx];
              const active = idx === editingIndex;
              const lbl = it.fieldValues._bundle_label?.trim();
              return (
                <button
                  key={it.payload.order.order_code}
                  type="button"
                  onClick={() => openItemEditor(idx)}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                    active
                      ? 'border-[#302D2B] bg-[#302D2B] text-white'
                      : st.isComplete
                        ? 'border-[#C5E9D6] bg-[#E5F6ED]/70 text-[#146145]'
                        : 'border-[#EAE8E5] bg-white text-[#5A544F]'
                  }`}
                >
                  {st.isComplete && <Check className="h-3.5 w-3.5" />}
                  <span>
                    ชิ้น {idx + 1}: {lbl || getShortProductName(it.payload.product.name)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {customLabel && (
          <div className="rounded-xl border border-[#EAE8E5] bg-white px-4 py-2.5 text-xs font-semibold text-[#302D2B]">
            กำลังทำ: ชิ้นที่ {editingIndex + 1} · {activeProduct.name} ({customLabel})
          </div>
        )}

        {isUnlim ? (
          <div className="mx-auto max-w-2xl">
            <UnlimitedPairWizard
              orderCode={activeCode}
              token={token}
              product={activeProduct}
              slots={activeItem.payload.slots}
              uploads={activeItem.uploads}
              uploadsBySlotId={uploadsBySlotId}
              duplicateHashes={dupHashes}
              fieldValues={activeItem.fieldValues}
              readOnly={readOnly}
              saveState={activeItem.saveState}
              swapSourceSlotId={
                swapState?.itemOrderCode === activeCode ? swapState.slotId : null
              }
              submitting={false}
              submitError={null}
              onRetrySave={() => onRetrySave(activeCode)}
              onSelectEmptySlot={(slot) => onSelectSlot(activeCode, slot)}
              onStartSwap={(slotId) => onStartSwap(activeCode, slotId)}
              onSwapWithTarget={(slot) => onSelectSlot(activeCode, slot)}
              onChangeField={(k, v) => onChangeField(activeCode, k, v)}
              onChangeFieldsBatch={(u) => onChangeFieldsBatch(activeCode, u)}
              onSlotsExpanded={(nextSlots) => onSlotsExpanded(activeCode, nextSlots)}
              onBatchUploaded={(newUploads) => onBatchUploaded(activeCode, newUploads)}
              onUploadDeleted={(slotId) => onUploadDeleted(activeCode, slotId)}
              onConfirmSubmit={() => closeItemEditor()}
            />
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={closeItemEditor}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-bold text-white shadow-sm hover:bg-[#AE422A]"
              >
                <Check className="h-4 w-4" />
                เสร็จสิ้นชิ้นที่ {editingIndex + 1} · กลับหน้ารวมชิ้นงาน
              </button>
            </div>
          </div>
        ) : (
          <FirstYear12mWizard
            orderCode={activeCode}
            token={token}
            product={activeProduct}
            slots={activeItem.payload.slots}
            fields={activeItem.payload.fields}
            uploads={activeItem.uploads}
            uploadsBySlotId={uploadsBySlotId}
            duplicateHashes={dupHashes}
            selectedVariant={activeItem.selectedVariant}
            fieldValues={activeItem.fieldValues}
            readOnly={readOnly}
            saveState={activeItem.saveState}
            swapSourceSlotId={
              swapState?.itemOrderCode === activeCode ? swapState.slotId : null
            }
            swapping={swapping}
            submitting={false}
            submitError={null}
            onRetrySave={() => onRetrySave(activeCode)}
            onSelectSlot={(slot) => onSelectSlot(activeCode, slot)}
            onCancelSwap={onCancelSwap}
            onChangeVariant={(k, v) => onChangeVariant(activeCode, k, v)}
            onChangeVariantsBatch={(u) => onChangeVariantsBatch(activeCode, u)}
            onChangeField={(k, v) => onChangeField(activeCode, k, v)}
            onChangeFieldsBatch={(u) => onChangeFieldsBatch(activeCode, u)}
            onBatchUploaded={(newUploads) => onBatchUploaded(activeCode, newUploads)}
            onClearedAllUploads={() => onClearedAllUploads(activeCode)}
            onConfirmSubmit={() => closeItemEditor()}
            bundleItemMode={{
              itemIndex: editingIndex + 1,
              totalItems: items.length,
              onFinishItem: closeItemEditor,
            }}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // MAIN BUNDLE HUB (3 Stages: 1. ชิ้นงานทั้งหมด -> 2. ที่อยู่จัดส่ง -> 3. ตรวจสอบ & ส่ง)
  // =========================================================================
  const hubSteps: Array<{ key: HubStage; num: number; label: string; done: boolean }> = [
    { key: 'items', num: 1, label: `ชิ้นงาน (${items.length})`, done: allItemsComplete && stage !== 'items' },
    { key: 'shipping', num: 2, label: 'ที่อยู่จัดส่ง', done: isShippingComplete && stage === 'review' },
    { key: 'review', num: 3, label: 'ตรวจสอบ & ส่ง', done: readOnly },
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-32 lg:pb-12">
      {/* Top 3-Stage Stepper */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-white p-3.5 shadow-sm sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#302D2B]">
            ออเดอร์รวม {items.length} ชิ้นงาน · กรอกที่อยู่ครั้งเดียว ส่งพร้อมกัน
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
              allItemsComplete
                ? 'bg-[#E5F6ED] text-[#146145]'
                : 'bg-[#FDF3DD] text-[#835611]'
            }`}
          >
            เสร็จแล้ว {completedItemCount}/{items.length} ชิ้น
          </span>
        </div>

        <nav className="grid grid-cols-3 gap-1.5" aria-label="ขั้นตอนส่งงานหลายชิ้น">
          {hubSteps.map((s) => {
            const active = stage === s.key;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => setStage(s.key)}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                    : s.done
                      ? 'border-[#C5E9D6] bg-[#E5F6ED]/65 text-[#146145]'
                      : 'border-[#EAE8E5] bg-white text-[#78726D] hover:bg-[#FAF9F7]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    active
                      ? 'bg-[#C65137] text-white'
                      : s.done
                        ? 'bg-[#146145] text-white'
                        : 'bg-[#F0EDE8] text-[#78726D]'
                  }`}
                >
                  {s.done ? <Check className="h-3 w-3" /> : s.num}
                </span>
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* STAGE 1: CHECKLIST OF ALL ITEMS */}
      {stage === 'items' && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#EAE8E5] bg-white overflow-hidden shadow-sm">
            <div className="border-b border-[#EAE8E5] px-4 py-3.5 sm:px-5">
              <h1 className="text-base font-bold text-[#302D2B] sm:text-lg">
                1. เลือกรูปและแต่งกรอบทีละชิ้นงาน
              </h1>
              <p className="mt-0.5 text-xs text-[#78726D]">
                แตะที่แต่ละชิ้นงานเพื่ออัปโหลดรูปและกรอกข้อความ ระบบบันทึกให้อัตโนมัติค่ะ
              </p>
            </div>

            <div className="divide-y divide-[#EAE8E5]">
              {items.map((item, idx) => {
                const st = itemStats[idx];
                const prod = item.payload.product;
                const itemLabel = item.fieldValues._bundle_label?.trim();
                const previewName =
                  item.fieldValues.child_name?.trim() ||
                  item.fieldValues.pet_name?.trim() ||
                  item.fieldValues.frame_caption?.trim() ||
                  '';

                return (
                  <button
                    key={item.payload.order.order_code}
                    type="button"
                    onClick={() => openItemEditor(idx)}
                    className="flex min-h-[86px] w-full items-center gap-3.5 px-4 py-3.5 text-left transition hover:bg-[#FAF9F7] active:bg-[#F3F1EE] sm:px-5"
                  >
                    <ProductSymbolIcon
                      slug={prod.slug}
                      layoutType={prod.layout_type}
                      name={prod.name}
                      className="h-12 w-12"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[#F5F3F0] px-1.5 py-0.5 text-[11px] font-bold text-[#5A544F]">
                          ชิ้นที่ {idx + 1}
                        </span>
                        {itemLabel && (
                          <span className="rounded-md bg-[#FDF6F4] px-2 py-0.5 text-[11px] font-semibold text-[#C65137]">
                            {itemLabel}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[15px] font-bold text-[#302D2B]">
                        {getShortProductName(prod.name)}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[#78726D]">
                        {st.progressText}
                        {previewName ? ` · ข้อความ: ${previewName}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {st.isComplete ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F6ED] px-2.5 py-1 text-xs font-bold text-[#146145]">
                          <Check className="h-3.5 w-3.5" />
                          เสร็จแล้ว
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF6F4] px-3 py-1 text-xs font-bold text-[#C65137]">
                          {st.uploadCount > 0 ? 'ทำต่อ' : 'เริ่มทำ'}
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {!readOnly && onAddMoreItem && items.length < 20 && (
              <div className="border-t border-[#EAE8E5] bg-[#FAF9F7] px-4 py-3 sm:px-5">
                {(() => {
                  const uniqueProds = Array.from(
                    new Map(items.map((it) => [it.payload.product.id, it.payload.product])).values(),
                  );
                  if (uniqueProds.length === 1) {
                    const p = uniqueProds[0];
                    return (
                      <button
                        type="button"
                        disabled={addingItem}
                        onClick={() => void onAddMoreItem(p.id)}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#C65137]/55 bg-white px-4 text-xs font-bold text-[#C65137] transition hover:bg-[#FDF6F4] active:scale-[0.99] disabled:opacity-50"
                      >
                        {addingItem ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            กำลังเพิ่มชิ้นงาน...
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            เพิ่ม {getShortProductName(p.name)} อีก 1 ชิ้น
                          </>
                        )}
                      </button>
                    );
                  }
                  return (
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold text-[#78726D]">
                        ต้องการสั่งเพิ่มในลิงก์นี้? แตะเลือกแบบที่ต้องการเพิ่ม:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {uniqueProds.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            disabled={addingItem}
                            onClick={() => void onAddMoreItem(p.id)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-dashed border-[#C65137]/55 bg-white px-3 text-xs font-bold text-[#C65137] hover:bg-[#FDF6F4] disabled:opacity-50"
                          >
                            {addingItem ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )}
                            เพิ่ม {getShortProductName(p.name)}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          <div className="hidden justify-end lg:flex">
            <button
              type="button"
              onClick={() => setStage('shipping')}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-bold text-white shadow-sm hover:bg-[#AE422A]"
            >
              <span>ถัดไป: กรอกที่อยู่จัดส่ง (ครั้งเดียว)</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* STAGE 2: SHARED SHIPPING ADDRESS (ONCE FOR ALL ITEMS) */}
      {stage === 'shipping' && (
        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm sm:p-5 space-y-4">
          <div className="flex items-start gap-2.5 border-b border-[#EAE8E5] pb-3.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF6F4] text-[#C65137]">
              <MapPin className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-[#302D2B]">
                2. ที่อยู่จัดส่ง (กรอกครั้งเดียว รวมทุกชิ้น)
              </h1>
              <p className="mt-0.5 text-xs text-[#78726D] sm:text-sm">
                ทั้ง {items.length} ชิ้นงานจะถูกจัดส่งรวมกันไปยังที่อยู่นี้ค่ะ
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="bundle-field-shipping_name"
                className="mb-1.5 block text-sm font-bold text-[#302D2B]"
              >
                ชื่อ-นามสกุลผู้รับ <span className="text-[#C65137]">*</span>
              </label>
              <input
                id="bundle-field-shipping_name"
                type="text"
                autoComplete="name"
                disabled={readOnly}
                maxLength={100}
                value={shippingValues.shipping_name}
                onChange={(e) => {
                  setShippingErrors((p) => ({ ...p, shipping_name: undefined }));
                  onChangeShipping('shipping_name', e.target.value);
                }}
                placeholder="เช่น คุณสมหญิง ใจดี"
                className={`input-minimal min-h-[48px] bg-white text-base ${
                  shippingErrors.shipping_name ? 'border-rose-400' : ''
                }`}
              />
              {shippingErrors.shipping_name && (
                <p className="mt-1.5 text-xs font-semibold text-rose-700">
                  {shippingErrors.shipping_name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bundle-field-shipping_phone"
                className="mb-1.5 block text-sm font-bold text-[#302D2B]"
              >
                เบอร์โทรศัพท์ <span className="text-[#C65137]">*</span>
              </label>
              <input
                id="bundle-field-shipping_phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                disabled={readOnly}
                maxLength={30}
                value={shippingValues.shipping_phone}
                onChange={(e) => {
                  setShippingErrors((p) => ({ ...p, shipping_phone: undefined }));
                  onChangeShipping('shipping_phone', e.target.value);
                }}
                placeholder="เช่น 081-234-5678"
                className={`input-minimal min-h-[48px] bg-white text-base ${
                  shippingErrors.shipping_phone ? 'border-rose-400' : ''
                }`}
              />
              {shippingErrors.shipping_phone && (
                <p className="mt-1.5 text-xs font-semibold text-rose-700">
                  {shippingErrors.shipping_phone}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bundle-field-shipping_address"
                className="mb-1.5 block text-sm font-bold text-[#302D2B]"
              >
                ที่อยู่จัดส่ง (พร้อมรหัสไปรษณีย์ 5 หลัก) <span className="text-[#C65137]">*</span>
              </label>
              <textarea
                id="bundle-field-shipping_address"
                rows={4}
                autoComplete="street-address"
                disabled={readOnly}
                maxLength={500}
                value={shippingValues.shipping_address}
                onChange={(e) => {
                  setShippingErrors((p) => ({ ...p, shipping_address: undefined }));
                  onChangeShipping('shipping_address', e.target.value);
                }}
                placeholder="บ้านเลขที่ / ถนน / แขวง-ตำบล / เขต-อำเภอ / จังหวัด / รหัสไปรษณีย์ 5 หลัก"
                className={`input-minimal resize-y bg-white text-base leading-relaxed ${
                  shippingErrors.shipping_address ? 'border-rose-400' : ''
                }`}
              />
              {shippingErrors.shipping_address && (
                <p className="mt-1.5 text-xs font-semibold text-rose-700">
                  {shippingErrors.shipping_address}
                </p>
              )}
            </div>
          </div>

          <div className="hidden items-center justify-between border-t border-[#EAE8E5] pt-4 lg:flex">
            <button
              type="button"
              onClick={() => setStage('items')}
              className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-5 text-sm font-semibold text-[#302D2B]"
            >
              <ArrowLeft className="h-4 w-4" />
              ย้อนกลับ
            </button>
            <button
              type="button"
              onClick={handleNextFromShipping}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-semibold text-white hover:bg-[#AE422A]"
            >
              <span>ถัดไป: ตรวจสอบรวมทุกชิ้น</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* STAGE 3: UNIFIED REVIEW & SINGLE SUBMIT */}
      {stage === 'review' && (
        <div className="space-y-4">
          {/* Each item summary card */}
          {items.map((item, idx) => {
            const st = itemStats[idx];
            const prod = item.payload.product;
            const itemLabel = item.fieldValues._bundle_label?.trim();
            const titleText =
              item.fieldValues.child_name?.trim() ||
              item.fieldValues.pet_name?.trim() ||
              item.fieldValues.frame_caption?.trim() ||
              '';

            return (
              <div
                key={item.payload.order.order_code}
                className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ProductSymbolIcon
                      slug={prod.slug}
                      layoutType={prod.layout_type}
                      name={prod.name}
                      className="h-10 w-10"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#78726D]">
                        ชิ้นที่ {idx + 1}
                        {itemLabel ? ` · ${itemLabel}` : ''}
                      </p>
                      <h2 className="truncate text-sm font-bold text-[#302D2B]">{prod.name}</h2>
                    </div>
                  </div>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => openItemEditor(idx)}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไข
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ${
                      st.isComplete
                        ? 'bg-[#E5F6ED] text-[#146145]'
                        : 'bg-[#FDF3DD] text-[#835611]'
                    }`}
                  >
                    {st.isComplete && <CheckCircle2 className="h-3.5 w-3.5" />}
                    {st.progressText}
                  </span>
                  {titleText && (
                    <span className="rounded-full bg-[#FAF9F7] px-2.5 py-0.5 font-semibold text-[#302D2B]">
                      ข้อความ: {titleText}
                    </span>
                  )}
                </div>

                {st.missingFieldLabels.length > 0 && (
                  <p className="text-xs font-semibold text-rose-700">
                    ยังขาดข้อมูลจำเป็น: {st.missingFieldLabels.join(', ')}
                  </p>
                )}
              </div>
            );
          })}

          {/* Shared Shipping Summary */}
          <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#EAE8E5] pb-2">
              <h2 className="text-sm font-bold text-[#302D2B]">ข้อมูลจัดส่ง (ส่งรวม 1 กล่อง)</h2>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => setStage('shipping')}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  แก้ไข
                </button>
              )}
            </div>
            {shippingValues.shipping_name || shippingValues.shipping_address ? (
              <dl className="divide-y divide-[#EAE8E5] text-xs sm:text-sm">
                <div className="flex justify-between gap-3 py-1.5">
                  <dt className="text-[#78726D]">ผู้รับ</dt>
                  <dd className="text-right font-semibold text-[#302D2B]">
                    {shippingValues.shipping_name || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 py-1.5">
                  <dt className="text-[#78726D]">เบอร์โทร</dt>
                  <dd className="text-right font-semibold text-[#302D2B]">
                    {shippingValues.shipping_phone || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 py-1.5">
                  <dt className="text-[#78726D]">ที่อยู่</dt>
                  <dd className="max-w-[65%] whitespace-pre-wrap text-right font-medium text-[#302D2B]">
                    {shippingValues.shipping_address || '-'}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs font-semibold text-rose-700">ยังไม่ได้กรอกที่อยู่จัดส่ง</p>
            )}
          </div>

          {(reviewError || submitError) && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{reviewError || submitError}</span>
            </div>
          )}

          {!readOnly && (
            <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2">
              <button
                type="button"
                disabled={submitting || totalUploadedPhotos === 0}
                onClick={handleTriggerSubmit}
                className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C65137] px-5 text-base font-bold text-white shadow-md transition hover:bg-[#AE422A] disabled:opacity-45"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    กำลังส่งงานทั้งหมดให้ร้าน...
                  </>
                ) : (
                  <>
                    <Send className="h-5 w-5" />
                    ยืนยันส่งรูปครบทั้ง {items.length} ชิ้นงานให้ร้าน
                  </>
                )}
              </button>
              <p className="text-center text-xs text-[#78726D]">
                หลังยืนยัน ทีมงานจะจัดทำแบบให้ตรวจทางแชทก่อนพิมพ์ค่ะ
              </p>
            </div>
          )}
        </div>
      )}

      {/* Mobile Sticky Bottom Action Bar */}
      {!readOnly && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#EAE8E5] bg-white/95 px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(48,45,43,0.08)] backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
            {stage === 'items' ? (
              <>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-[#302D2B]">
                    เสร็จ {completedItemCount}/{items.length} ชิ้นงาน
                  </p>
                  <p className="truncate text-[11.5px] text-[#78726D]">
                    รูปทั้งหมด {totalUploadedPhotos} รูป
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStage('shipping')}
                  className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-[#C65137] px-5 text-sm font-bold text-white shadow-sm"
                >
                  <span>กรอกที่อยู่</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </>
            ) : stage === 'shipping' ? (
              <>
                <button
                  type="button"
                  onClick={() => setStage('items')}
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 text-xs font-semibold text-[#302D2B]"
                >
                  ย้อนกลับ
                </button>
                <button
                  type="button"
                  onClick={handleNextFromShipping}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#C65137] px-5 text-sm font-bold text-white shadow-sm"
                >
                  <span>ตรวจสอบข้อมูล</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setStage('shipping')}
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 text-xs font-semibold text-[#302D2B]"
                >
                  ย้อนกลับ
                </button>
                <button
                  type="button"
                  disabled={submitting || totalUploadedPhotos === 0}
                  onClick={handleTriggerSubmit}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#C65137] px-5 text-sm font-bold text-white shadow-sm disabled:opacity-45"
                >
                  <span>{submitting ? 'กำลังส่ง...' : `ยืนยันส่งทั้ง ${items.length} ชิ้น`}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Incomplete Bundle Confirmation Modal */}
      {incompleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={submitting ? undefined : () => setIncompleteOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-center text-base font-bold text-[#302D2B]">
              ยังมีชิ้นงานที่รูปยังไม่ครบ ({completedItemCount}/{items.length} ชิ้นเสร็จแล้ว)
            </h3>
            <p className="mt-2 text-center text-xs leading-relaxed text-[#78726D]">
              แนะนำให้ใส่รูปให้ครบทุกชิ้นก่อนส่งค่ะ หรือหากต้องการส่งเท่าที่มีก่อนแล้วค่อยส่งเพิ่มทางแชท
              สามารถยืนยันส่งได้เลย
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setIncompleteOpen(false);
                  setStage('items');
                }}
                className="flex min-h-[46px] flex-1 items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B]"
              >
                กลับไปใส่รูปเพิ่ม
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setIncompleteOpen(false);
                  onConfirmSubmitBundle(true);
                }}
                className="flex min-h-[46px] flex-1 items-center justify-center rounded-2xl bg-[#C65137] px-4 text-sm font-bold text-white"
              >
                ยืนยันส่งเท่าที่มี
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
