import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DynamicFieldsForm } from '../components/DynamicFieldsForm';
import { InAppBrowserBanner } from '../components/InAppBrowserBanner';
import { ProofReviewCard } from '../components/ProofReviewCard';
import { SlotGrid } from '../components/SlotGrid';
import { StatusBadge } from '../components/StatusBadge';
import { UploadModal } from '../components/UploadModal';
import { YimoryLogo } from '../components/YimoryLogo';
import {
  fetchCustomerOrder,
  patchCustomerOrder,
  submitCustomerOrder,
  swapOrderSlots,
} from '../lib/api';
import { LOW_RES_THRESHOLD_PX } from '../lib/imageUtils';
import type {
  CustomerOrderPayload,
  OrderUpload,
  ProductSlot,
} from '../types/domain';

export function OrderUploadPage() {
  const params = new URLSearchParams(window.location.search);
  const orderCode = params.get('order')?.trim() ?? '';
  const token = params.get('token')?.trim() ?? '';

  const [payload, setPayload] = useState<CustomerOrderPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedVariant, setSelectedVariant] = useState<Record<string, string>>({});
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [uploads, setUploads] = useState<OrderUpload[]>([]);

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saveTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<{
    selected_variant: Record<string, string>;
    field_values: Record<string, string>;
  } | null>(null);

  const [activeSlot, setActiveSlot] = useState<ProductSlot | null>(null);
  const [swapSourceSlotId, setSwapSourceSlotId] = useState<string | null>(null);
  const [swapping, setSwapping] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!orderCode || !token) {
      setLoadError('ลิงก์ไม่ครบถ้วน กรุณาเปิดจากลิงก์ที่ทางร้าน YIMORY ส่งให้ในแชท');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    fetchCustomerOrder(orderCode, token)
      .then((data) => {
        if (cancelled) return;
        setPayload(data);
        setUploads(data.uploads);

        // เติมค่า default ของ variant และ fields หากยังว่าง
        const initVariant: Record<string, string> = {};
        for (const v of data.product.variants ?? []) {
          if (v.default) initVariant[v.key] = v.default;
        }
        const mergedVariant = { ...initVariant, ...(data.order.selected_variant ?? {}) };

        const initFields: Record<string, string> = {};
        for (const f of data.fields ?? []) {
          if (f.default_value) initFields[f.field_key] = f.default_value;
        }
        const mergedFields = { ...initFields, ...(data.order.field_values ?? {}) };
        if (data.order.customer_note && !mergedFields.customer_note) {
          mergedFields.customer_note = data.order.customer_note;
        }

        setSelectedVariant(mergedVariant);
        setFieldValues(mergedFields);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลออเดอร์ได้');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [orderCode, token]);

  const flushAutoSave = useCallback(async () => {
    if (!latestDraftRef.current || !orderCode || !token) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const draft = latestDraftRef.current;
    latestDraftRef.current = null;
    setSaveState('saving');
    try {
      const { order } = await patchCustomerOrder(orderCode, token, {
        selected_variant: draft.selected_variant,
        field_values: draft.field_values,
        customer_note: draft.field_values.customer_note ?? null,
      });
      setPayload((prev) => (prev ? { ...prev, order } : prev));
      setSaveState('saved');
    } catch {
      setSaveState('error');
    }
  }, [orderCode, token]);

  const scheduleAutoSave = useCallback(
    (nextVariant: Record<string, string>, nextFields: Record<string, string>) => {
      latestDraftRef.current = {
        selected_variant: nextVariant,
        field_values: nextFields,
      };
      setSaveState('saving');
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        void flushAutoSave();
      }, 650);
    },
    [flushAutoSave],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const uploadsBySlotId = useMemo(() => {
    return new Map(uploads.map((u) => [u.slot_id, u]));
  }, [uploads]);

  const duplicateHashes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of uploads) {
      counts.set(u.file_hash, (counts.get(u.file_hash) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [hash, count] of counts.entries()) {
      if (count > 1) dups.add(hash);
    }
    return dups;
  }, [uploads]);

  const lowResCount = useMemo(() => {
    return uploads.filter(
      (u) =>
        (u.width && u.width < LOW_RES_THRESHOLD_PX) ||
        (u.height && u.height < LOW_RES_THRESHOLD_PX),
    ).length;
  }, [uploads]);

  const readOnly = payload ? payload.order.status !== 'PENDING_UPLOAD' : true;

  const requiredSlots = useMemo(
    () => (payload?.slots ?? []).filter((s) => s.is_required),
    [payload],
  );

  const uploadedRequiredCount = useMemo(
    () => requiredSlots.filter((s) => uploadsBySlotId.has(s.id)).length,
    [requiredSlots, uploadsBySlotId],
  );

  const missingRequiredFields = useMemo(() => {
    return (payload?.fields ?? []).filter(
      (f) => f.is_required && !(fieldValues[f.field_key] ?? '').trim(),
    );
  }, [payload, fieldValues]);

  const canSubmit =
    !readOnly &&
    requiredSlots.length > 0 &&
    uploadedRequiredCount === requiredSlots.length &&
    missingRequiredFields.length === 0;

  const handleChangeVariant = (key: string, value: string) => {
    const next = { ...selectedVariant, [key]: value };
    setSelectedVariant(next);
    scheduleAutoSave(next, fieldValues);
  };

  const handleChangeField = (key: string, value: string) => {
    const next = { ...fieldValues, [key]: value };
    setFieldValues(next);
    scheduleAutoSave(selectedVariant, next);
  };

  const handleSelectSlot = async (slot: ProductSlot) => {
    if (swapSourceSlotId) {
      if (swapSourceSlotId === slot.id) {
        setSwapSourceSlotId(null);
        return;
      }
      setSwapping(true);
      setSubmitError(null);
      try {
        const { uploads: updatedUploads } = await swapOrderSlots(
          orderCode,
          token,
          swapSourceSlotId,
          slot.id,
        );
        setUploads(updatedUploads);
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถสลับตำแหน่งรูปได้');
      } finally {
        setSwapping(false);
        setSwapSourceSlotId(null);
      }
      return;
    }

    setActiveSlot(slot);
  };

  const handleSubmitOrder = async () => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      await flushAutoSave();
      const { order } = await submitCustomerOrder(orderCode, token);
      setPayload((prev) => (prev ? { ...prev, order } : prev));
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถยืนยันส่งงานได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyReplyCode = async () => {
    if (!payload) return;
    const text = `ส่งรูปครบเรียบร้อยแล้วค่ะ รหัสออเดอร์: ${payload.order.order_code}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      window.prompt('คัดลอกข้อความนี้ส่งกลับให้แอดมินในแชท:', text);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4">
        <YimoryLogo size="lg" />
        <div className="inline-flex items-center gap-2 text-sm text-yimory-muted">
          <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
          กำลังโหลดข้อมูลคำสั่งซื้อ...
        </div>
      </div>
    );
  }

  if (loadError || !payload) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card-minimal w-full max-w-md p-6 text-center">
          <YimoryLogo size="md" className="mb-4" />
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-yimory-coral" />
          <h1 className="text-base font-medium text-yimory-ink">ไม่สามารถเปิดหน้าอัปโหลดได้</h1>
          <p className="mt-2 text-sm text-yimory-muted">{loadError}</p>
        </div>
      </div>
    );
  }

  const { order, product, slots, fields } = payload;

  return (
    <div className="min-h-screen pb-16">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-yimory-border/80 bg-yimory-bg/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <YimoryLogo size="md" />
            <span className="hidden h-4 w-px bg-yimory-border sm:inline-block" />
            <span className="hidden text-xs text-yimory-muted sm:inline-block">
              {product.name}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="rounded-full bg-yimory-sand px-3 py-1 text-xs font-medium tracking-wide text-yimory-ink">
              {order.order_code}
            </span>
            <StatusBadge status={order.status} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 sm:px-6">
        <InAppBrowserBanner />

        {/* Phase 2: Draft Proof Review Card (แสดงเมื่อทีมงานส่งดราฟต์ให้ตรวจ) */}
        {(payload.proofs ?? []).length > 0 && (
          <ProofReviewCard
            orderCode={order.order_code}
            token={token}
            proofs={payload.proofs ?? []}
            onResponded={(updatedProof, updatedOrder) => {
              setPayload((prev) =>
                prev
                  ? {
                      ...prev,
                      order: updatedOrder,
                      proofs: (prev.proofs ?? []).map((p) =>
                        p.id === updatedProof.id ? updatedProof : p,
                      ),
                    }
                  : prev,
              );
            }}
          />
        )}

        {/* Submitted Confirmation Card */}
        {readOnly && (
          <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-emerald-950 shadow-soft">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                <div>
                  <h2 className="text-base font-medium">
                    ได้รับรูปภาพและรายละเอียดเรียบร้อยแล้ว
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-emerald-900/80 sm:text-sm">
                    กรุณากดคัดลอกรหัสออเดอร์ด้านล่างแล้วส่งกลับในแชท เพื่อให้ทีมออกแบบเริ่มดำเนินการได้เลยค่ะ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyReplyCode}
                className="btn-primary shrink-0"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-4 w-4" />
                    คัดลอกข้อความแล้ว
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    คัดลอกรหัสส่งกลับแชท
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Swap Mode Banner */}
        {swapSourceSlotId && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-yimory-coral/40 bg-yimory-coral-soft px-4 py-3 text-xs text-yimory-ink sm:text-sm">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-yimory-coral" />
              <span>
                <strong>โหมดสลับตำแหน่ง:</strong> แตะที่ช่องปลายทางที่ต้องการสลับรูปได้เลย
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSwapSourceSlotId(null)}
              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-medium text-yimory-ink shadow-sm hover:bg-yimory-sand"
            >
              <X className="h-3.5 w-3.5" />
              ยกเลิก
            </button>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left: Template Grid Preview */}
          <section className="lg:col-span-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-lg font-medium text-yimory-ink">{product.name}</h1>
                <p className="text-xs text-yimory-muted">
                  แตะที่แต่ละช่องเพื่ออัปโหลดรูปภาพ • ระบบบันทึกอัตโนมัติทีละช่อง
                </p>
              </div>
              <div className="text-right text-xs font-medium text-yimory-ink">
                อัปโหลดแล้ว{' '}
                <span className="text-yimory-coral">
                  {uploadedRequiredCount}/{requiredSlots.length}
                </span>{' '}
                ช่องจำเป็น
              </div>
            </div>

            {/* Progress bar */}
            <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-yimory-border/70">
              <div
                className="h-full rounded-full bg-yimory-coral transition-all duration-300"
                style={{
                  width: `${
                    requiredSlots.length > 0
                      ? Math.round((uploadedRequiredCount / requiredSlots.length) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>

            <div className="relative">
              {swapping && (
                <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-white/70 backdrop-blur-[1px]">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium shadow-md">
                    <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
                    กำลังสลับตำแหน่งรูป...
                  </span>
                </div>
              )}
              <SlotGrid
                product={product}
                slots={slots}
                uploadsBySlotId={uploadsBySlotId}
                duplicateHashes={duplicateHashes}
                fieldValues={fieldValues}
                selectedVariant={selectedVariant}
                readOnly={readOnly}
                swapSourceSlotId={swapSourceSlotId}
                onSelectSlot={handleSelectSlot}
              />
            </div>

            {/* Soft warning summary (non-blocking) */}
            {(lowResCount > 0 || duplicateHashes.size > 0) && (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900">
                {lowResCount > 0 && (
                  <p>• มี {lowResCount} ช่องที่ภาพความละเอียดต่ำกว่า 800px (แนะนำให้เปลี่ยนเป็นภาพต้นฉบับหากมี)</p>
                )}
                {duplicateHashes.size > 0 && (
                  <p>• พบภาพซ้ำกันในบางช่อง สามารถแตะที่ช่องที่มีไอคอนเตือนสีเหลืองเพื่อตรวจสอบได้</p>
                )}
              </div>
            )}
          </section>

          {/* Right: Dynamic Form + Submit */}
          <section className="space-y-5 lg:col-span-5">
            <div className="card-minimal p-5">
              <DynamicFieldsForm
                product={product}
                fields={fields}
                selectedVariant={selectedVariant}
                fieldValues={fieldValues}
                readOnly={readOnly}
                saveState={saveState}
                onChangeVariant={handleChangeVariant}
                onChangeField={handleChangeField}
              />
            </div>

            {!readOnly && (
              <div className="card-minimal p-5">
                {submitError && (
                  <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {submitError}
                  </div>
                )}

                {!canSubmit && (
                  <div className="mb-3 space-y-1 text-xs text-yimory-muted">
                    {uploadedRequiredCount < requiredSlots.length && (
                      <p>
                        • ยังขาดรูปอีก{' '}
                        <strong className="text-yimory-ink">
                          {requiredSlots.length - uploadedRequiredCount} ช่อง
                        </strong>
                      </p>
                    )}
                    {missingRequiredFields.length > 0 && (
                      <p>
                        • กรุณากรอกข้อมูลที่จำเป็น:{' '}
                        <strong className="text-yimory-ink">
                          {missingRequiredFields.map((f) => f.label_th).join(', ')}
                        </strong>
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!canSubmit || submitting}
                  onClick={handleSubmitOrder}
                  className="btn-primary w-full py-3 text-sm"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      กำลังยืนยันการส่งรูป...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      ยืนยันส่งรูปให้ทีม YIMORY
                    </>
                  )}
                </button>
                <p className="mt-2.5 text-center text-[11px] text-yimory-muted">
                  เมื่อกดยืนยันแล้ว ระบบจะล็อกข้อมูลเพื่อให้ทีมออกแบบเริ่มทำแบบให้ทันที
                </p>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Upload / Slot Action Modal */}
      {activeSlot && (
        <UploadModal
          orderCode={order.order_code}
          token={token}
          slot={activeSlot}
          currentUpload={uploadsBySlotId.get(activeSlot.id)}
          isDuplicate={Boolean(
            uploadsBySlotId.get(activeSlot.id) &&
              duplicateHashes.has(uploadsBySlotId.get(activeSlot.id)!.file_hash),
          )}
          readOnly={readOnly}
          canSwap={slots.length > 1}
          onClose={() => setActiveSlot(null)}
          onUploaded={(newUpload) => {
            setUploads((prev) => {
              const filtered = prev.filter((u) => u.slot_id !== newUpload.slot_id);
              return [...filtered, newUpload];
            });
          }}
          onDeleted={(slotId) => {
            setUploads((prev) => prev.filter((u) => u.slot_id !== slotId));
          }}
          onStartSwap={(slotId) => setSwapSourceSlotId(slotId)}
        />
      )}
    </div>
  );
}
