import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  MessageCircle,
  Send,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatedCheckmark } from '../components/AnimatedCheckmark';
import { DynamicFieldsForm } from '../components/DynamicFieldsForm';
import { InAppBrowserBanner } from '../components/InAppBrowserBanner';
import { ProofReviewCard } from '../components/ProofReviewCard';
import { ScrollReveal } from '../components/ScrollReveal';
import { SlotGrid } from '../components/SlotGrid';
import { SlotLabelEditor } from '../components/SlotLabelEditor';
import { StatusBadge } from '../components/StatusBadge';
import { MotionConfettiOverlay } from '../components/ui/motion-confetti';
import { UnlimitedPairGallery } from '../components/UnlimitedPairGallery';
import { UploadModal } from '../components/UploadModal';
import { YimoryLoader } from '../components/YimoryLoader';
import { YimoryLogo } from '../components/YimoryLogo';
import {
  fetchCustomerOrder,
  patchCustomerOrder,
  submitCustomerOrder,
  swapOrderSlots,
} from '../lib/api';
import { LOW_RES_THRESHOLD_PX } from '../lib/imageUtils';
import { calculateFrame4x6Summary, isUnlimitedPairProduct } from '../lib/pairPricing';
import { getSlotLabelFieldKey } from '../lib/slotLabels';
import { getCourierOption, getTrackingUrl } from '../lib/tracking';
import type {
  CustomerOrderPayload,
  OrderUpload,
  ProductSlot,
} from '../types/domain';

const MESSENGER_URL = 'https://m.me/yimorystudio';
const LINE_OA_URL = 'https://lin.ee/UQGgETA';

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
  const [showIncompleteModal, setShowIncompleteModal] = useState(false);
  const [showPairUpsellModal, setShowPairUpsellModal] = useState(false);
  const [externalAddTrigger, setExternalAddTrigger] = useState(0);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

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
  const isUnlimitedPairs = isUnlimitedPairProduct(payload?.product);
  const pairSummary = useMemo(
    () => calculateFrame4x6Summary(uploads.length),
    [uploads.length],
  );

  const requiredSlots = useMemo(
    () => (payload?.slots ?? []).filter((s) => s.is_required),
    [payload],
  );

  const missingSlots = useMemo(
    () =>
      isUnlimitedPairs
        ? uploads.length >= 2
          ? []
          : requiredSlots.filter((s) => !uploadsBySlotId.has(s.id))
        : requiredSlots.filter((s) => !uploadsBySlotId.has(s.id)),
    [isUnlimitedPairs, uploads.length, requiredSlots, uploadsBySlotId],
  );

  const uploadedRequiredCount = requiredSlots.length - missingSlots.length;

  const missingRequiredFields = useMemo(() => {
    return (payload?.fields ?? []).filter(
      (f) => f.is_required && !(fieldValues[f.field_key] ?? '').trim(),
    );
  }, [payload, fieldValues]);

  const handleChangeVariant = (key: string, value: string) => {
    const next = { ...selectedVariant, [key]: value };
    setSelectedVariant(next);
    scheduleAutoSave(next, fieldValues);
  };

  const handleChangeVariantsBatch = (updates: Record<string, string>) => {
    const next = { ...selectedVariant, ...updates };
    setSelectedVariant(next);
    scheduleAutoSave(next, fieldValues);
  };

  const handleChangeField = (key: string, value: string) => {
    const next = { ...fieldValues, [key]: value };
    setFieldValues(next);
    scheduleAutoSave(selectedVariant, next);
  };

  const handleChangeFieldsBatch = (updates: Record<string, string>) => {
    const next = { ...fieldValues, ...updates };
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

  const performSubmit = async (allowIncomplete: boolean) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      await flushAutoSave();
      const { order } = await submitCustomerOrder(orderCode, token, allowIncomplete);
      setPayload((prev) => (prev ? { ...prev, order } : prev));
      setShowIncompleteModal(false);
      setShowPairUpsellModal(false);
      setShowSuccessModal(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถยืนยันส่งงานได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitButtonClick = () => {
    setSubmitError(null);
    if (readOnly || submitting) return;

    if (uploads.length === 0) {
      setSubmitError('กรุณาอัปโหลดรูปภาพอย่างน้อย 1 รูปก่อนกดยืนยันส่งงานค่ะ');
      return;
    }

    if (missingRequiredFields.length > 0) {
      const names = missingRequiredFields.map((f) => f.label_th).join(', ');
      setSubmitError(`กรุณากรอกข้อมูลที่จำเป็นให้ครบก่อนส่งงาน: ${names}`);
      const firstKey = missingRequiredFields[0].field_key;
      document.getElementById(`field-${firstKey}`)?.focus();
      return;
    }

    if (isUnlimitedPairs) {
      // Gently prompt on odd counts (1, 3, 5...) or upsell milestones (2 or 4 frames)
      if (pairSummary.isOdd || uploads.length === 2 || uploads.length === 4) {
        setShowPairUpsellModal(true);
        return;
      }
      void performSubmit(false);
      return;
    }

    if (missingSlots.length > 0) {
      setShowIncompleteModal(true);
      return;
    }

    void performSubmit(false);
  };

  const handleCopyReplyCode = async () => {
    if (!payload) return;
    const customerLabel = payload.order.customer_name
      ? ` (คุณ ${payload.order.customer_name})`
      : '';
    const pairDetail = isUnlimitedPairs
      ? ` • ${uploads.length} รูป (${pairSummary.billablePairs} คู่ / ${pairSummary.billableFrames} กรอบ ฿${pairSummary.promoPrice.toLocaleString('th-TH')})`
      : '';
    const text = `ส่งรูปเรียบร้อยแล้วค่ะ${customerLabel} รหัสออเดอร์: ${payload.order.order_code}${pairDetail}`;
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
      <YimoryLoader
        message="กำลังเตรียมหน้าส่งรูปของคุณ..."
        subMessage="yimory. Personalized Gift Studio"
      />
    );
  }

  if (loadError || !payload) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card-minimal w-full max-w-md p-7 text-center">
          <div className="mb-4 flex justify-center">
            <YimoryLogo variant="full" size="md" />
          </div>
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-yimory-coral" />
          <h1 className="text-base font-medium text-yimory-ink">ไม่สามารถเปิดหน้าอัปโหลดได้</h1>
          <p className="mt-2 text-sm text-yimory-muted">{loadError}</p>
        </div>
      </div>
    );
  }

  const { order, product, slots, fields } = payload;
  const customerName = order.customer_name?.trim();

  return (
    <div className="min-h-screen pb-16">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-yimory-border/80 bg-yimory-bg/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
            <YimoryLogo variant="horizontal" size="md" />
            <span className="hidden h-4 w-px bg-yimory-border sm:inline-block" />
            <span className="hidden text-xs text-yimory-muted sm:inline-block">
              {product.name}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-yimory-sand px-3 py-1 text-xs font-medium tracking-wide text-yimory-ink">
              {order.order_code}
            </span>
            <StatusBadge status={order.status} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-5 sm:px-6">
        <InAppBrowserBanner />

        {/* Personalized Customer Greeting Banner */}
        {customerName && (
          <ScrollReveal>
            <div className="mb-5 flex items-center gap-3.5 rounded-2xl border border-yimory-border bg-gradient-to-r from-white via-yimory-coral-soft/45 to-yimory-sun-soft/60 px-4 py-3.5 shadow-soft transition-all duration-200 hover:border-yimory-coral/40 hover:shadow-[0_8px_24px_rgba(226,137,113,0.14)] sm:px-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-yimory-border/70">
                <YimoryLogo variant="icon" size="sm" />
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-base font-semibold text-yimory-brown sm:text-lg">
                  <span>สวัสดีคุณ {customerName}</span>
                  <Sparkles className="h-4 w-4 shrink-0 text-yimory-sun" />
                </p>
                <p className="mt-0.5 text-sm text-yimory-muted">
                  ยินดีต้อนรับสู่ YIMORY Studio ค่ะ เลือกอัปโหลดรูปและปรับข้อความสำหรับออเดอร์{' '}
                  <strong className="font-medium text-yimory-ink">{order.order_code}</strong> ได้เลยนะคะ
                </p>
              </div>
            </div>
          </ScrollReveal>
        )}

        {/* Phase 2: Draft Proof Review Card */}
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

        {/* Shipping Tracking Card (แสดงให้ลูกค้าเมื่อแอดมินกรอกเลขพัสดุแล้ว) */}
        {order.field_values?.tracking_number && (
          <ScrollReveal>
            <div className="mb-6 rounded-2xl border-2 border-yimory-coral/45 bg-gradient-to-br from-white via-yimory-coral-soft/40 to-yimory-sun-soft/50 p-5 shadow-soft">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-yimory-coral text-white shadow-sm">
                    <Truck className="h-6 w-6" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-yimory-coral">
                      จัดส่งสินค้าเรียบร้อยแล้ว! 🚚✨
                    </p>
                    <h2 className="mt-0.5 text-lg font-semibold text-yimory-brown">
                      {getCourierOption(order.field_values?.shipping_carrier).label}
                    </h2>
                    <p className="mt-1 font-mono text-base sm:text-lg font-bold tracking-wider text-yimory-ink">
                      {order.field_values.tracking_number}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const code = order.field_values?.tracking_number ?? '';
                      try {
                        await navigator.clipboard.writeText(code);
                        setCopiedTracking(true);
                        setTimeout(() => setCopiedTracking(false), 2500);
                      } catch {
                        window.prompt('คัดลอกเลขพัสดุ:', code);
                      }
                    }}
                    className="btn-secondary flex-1 sm:flex-initial"
                  >
                    {copiedTracking ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-600" />
                        คัดลอกเลขแล้ว
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        คัดลอกเลขพัสดุ
                      </>
                    )}
                  </button>
                  <a
                    href={getTrackingUrl(
                      order.field_values?.shipping_carrier,
                      order.field_values.tracking_number,
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-primary flex-1 sm:flex-initial"
                  >
                    <ExternalLink className="h-4 w-4" />
                    เช็กสถานะพัสดุ
                  </a>
                </div>
              </div>
            </div>
          </ScrollReveal>
        )}

        {/* Submitted Confirmation Banner */}
        {readOnly && (
          <ScrollReveal>
            <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-5 text-emerald-950 shadow-soft">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <AnimatedCheckmark size="md" />
                    <div>
                      <h2 className="text-base font-medium">
                        ส่งรูปภาพและรายละเอียดเรียบร้อยแล้ว
                        {customerName ? ` ขอบคุณค่ะ คุณ ${customerName}` : ''}
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-emerald-900/80 sm:text-sm">
                        คัดลอกรหัสออเดอร์แล้วกดแชทต่อทาง Messenger หรือ LINE OA เพื่อแจ้งทีมออกแบบได้เลยค่ะ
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
                        คัดลอกรหัสแล้ว
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        คัดลอกรหัสส่งกลับแชท
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap gap-2.5 border-t border-emerald-200/70 pt-3.5">
                  <a
                    href={MESSENGER_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#0084FF] px-4 py-2.5 text-xs font-medium text-white shadow-sm transition-all duration-200 hover:scale-[1.02] hover:bg-[#0073E6] hover:shadow-md active:scale-[0.96] sm:flex-initial"
                  >
                    <MessageCircle className="h-4 w-4" />
                    แชทต่อทาง Facebook Messenger
                  </a>
                  <a
                    href={LINE_OA_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#06C755] px-4 py-2.5 text-xs font-medium text-white shadow-sm transition-all duration-200 hover:scale-[1.02] hover:bg-[#05B34C] hover:shadow-md active:scale-[0.96] sm:flex-initial"
                  >
                    <MessageCircle className="h-4 w-4" />
                    แชทต่อทาง LINE OA
                  </a>
                </div>
              </div>
            </div>
          </ScrollReveal>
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
          <ScrollReveal delayMs={40} className="lg:col-span-7">
            <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-xl font-semibold text-yimory-ink">{product.name}</h1>
                <p className="text-sm text-yimory-muted">
                  {isUnlimitedPairs
                    ? 'อัปโหลดรูปได้ไม่จำกัด • ยิ่งสั่งหลายคู่ ยิ่งประหยัด • ระบบบันทึกอัตโนมัติ'
                    : 'แตะที่แต่ละช่องเพื่ออัปโหลดรูปภาพ • ระบบบันทึกอัตโนมัติทีละช่อง'}
                </p>
              </div>
              {!isUnlimitedPairs && (
                <div className="text-right text-sm font-semibold text-yimory-ink">
                  อัปโหลดแล้ว{' '}
                  <span className="text-yimory-coral">
                    {uploadedRequiredCount}/{requiredSlots.length}
                  </span>{' '}
                  ช่อง
                </div>
              )}
            </div>

            {/* Progress bar (สำหรับสินค้ารูปแบบช่องคงที่) */}
            {!isUnlimitedPairs && (
              <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-yimory-sand">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-yimory-coral to-yimory-sun transition-all duration-300"
                  style={{
                    width: `${
                      requiredSlots.length > 0
                        ? Math.round((uploadedRequiredCount / requiredSlots.length) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            )}

            <div className="relative">
              {swapping && (
                <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-white/75 backdrop-blur-[1px]">
                  <YimoryLoader compact message="กำลังสลับตำแหน่งรูป..." />
                </div>
              )}
              {isUnlimitedPairs ? (
                <UnlimitedPairGallery
                  orderCode={order.order_code}
                  token={token}
                  slots={slots}
                  uploads={uploads}
                  uploadsBySlotId={uploadsBySlotId}
                  duplicateHashes={duplicateHashes}
                  fieldValues={fieldValues}
                  readOnly={readOnly}
                  swapSourceSlotId={swapSourceSlotId}
                  onSelectSlot={handleSelectSlot}
                  onChangeOrientation={(slotKey, orientation) => {
                    handleChangeField(`orient_${slotKey}`, orientation);
                  }}
                  onChangeFrameCount={(nextCount) => {
                    handleChangeField('initial_frame_count', String(nextCount));
                  }}
                  onSlotsExpanded={(nextSlots) => {
                    setPayload((prev) => (prev ? { ...prev, slots: nextSlots } : prev));
                  }}
                  onBatchUploaded={(newUploads) => {
                    setUploads((prev) => {
                      const nextMap = new Map(prev.map((u) => [u.slot_id, u]));
                      for (const u of newUploads) {
                        nextMap.set(u.slot_id, u);
                      }
                      return Array.from(nextMap.values());
                    });
                  }}
                  externalAddTrigger={externalAddTrigger}
                />
              ) : (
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
              )}
            </div>

            {/* Editable 12-Month / Slot Labels Editor (สำหรับกรอบรูป 12 เดือน / นาฬิกา ฯลฯ) */}
            {!isUnlimitedPairs && (
              <SlotLabelEditor
                slots={slots}
                fieldValues={fieldValues}
                readOnly={readOnly}
                onChangeField={handleChangeField}
                onChangeFieldsBatch={handleChangeFieldsBatch}
              />
            )}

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
          </ScrollReveal>

          {/* Right: Dynamic Form + Submit */}
          <ScrollReveal delayMs={120} className="space-y-5 lg:col-span-5">
            <section className="space-y-5">
            <div className="card-minimal p-5">
              <DynamicFieldsForm
                product={product}
                fields={fields}
                selectedVariant={selectedVariant}
                fieldValues={fieldValues}
                readOnly={readOnly}
                saveState={saveState}
                onChangeVariant={handleChangeVariant}
                onChangeVariantsBatch={handleChangeVariantsBatch}
                onChangeField={handleChangeField}
              />
            </div>

            {/* Shipping Info Card (ชื่อผู้รับ • เบอร์โทร • ที่อยู่จัดส่ง — Auto-save อัตโนมัติ) */}
            <div className="card-minimal p-5">
              <div className="mb-4 flex items-center gap-2 border-b border-yimory-border/80 pb-3">
                <MapPin className="h-5 w-5 text-yimory-coral" />
                <div>
                  <h2 className="text-lg font-semibold text-yimory-brown">
                    ข้อมูลสำหรับจัดส่งสินค้า
                  </h2>
                  <p className="text-xs sm:text-sm text-yimory-muted">
                    กรอกชื่อ-ที่อยู่และเบอร์โทรเพื่อให้ทางร้านจัดส่งได้ถูกต้อง (บันทึกอัตโนมัติ)
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="field-shipping_name"
                    className="mb-1.5 block text-sm sm:text-base font-semibold text-yimory-ink"
                  >
                    ชื่อ-นามสกุลผู้รับ
                  </label>
                  <input
                    id="field-shipping_name"
                    type="text"
                    disabled={readOnly}
                    maxLength={100}
                    value={fieldValues.shipping_name ?? ''}
                    onChange={(e) => handleChangeField('shipping_name', e.target.value)}
                    placeholder="เช่น คุณสมหญิง ใจดี"
                    className="input-minimal"
                  />
                </div>

                <div>
                  <label
                    htmlFor="field-shipping_phone"
                    className="mb-1.5 block text-sm sm:text-base font-semibold text-yimory-ink"
                  >
                    เบอร์โทรศัพท์
                  </label>
                  <input
                    id="field-shipping_phone"
                    type="tel"
                    disabled={readOnly}
                    maxLength={30}
                    value={fieldValues.shipping_phone ?? ''}
                    onChange={(e) => handleChangeField('shipping_phone', e.target.value)}
                    placeholder="เช่น 081-234-5678"
                    className="input-minimal"
                  />
                </div>

                <div>
                  <label
                    htmlFor="field-shipping_address"
                    className="mb-1.5 block text-sm sm:text-base font-semibold text-yimory-ink"
                  >
                    ที่อยู่จัดส่ง (บ้านเลขที่ / ถนน / แขวง-ตำบล / เขต-อำเภอ / จังหวัด / รหัสไปรษณีย์)
                  </label>
                  <textarea
                    id="field-shipping_address"
                    rows={3}
                    disabled={readOnly}
                    maxLength={400}
                    value={fieldValues.shipping_address ?? ''}
                    onChange={(e) => handleChangeField('shipping_address', e.target.value)}
                    placeholder="กรอกที่อยู่สำหรับจัดส่งพัสดุ..."
                    className="input-minimal resize-none"
                  />
                </div>
              </div>
            </div>

            {!readOnly && (
              <div className="card-minimal p-5">
                {submitError && (
                  <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    {submitError}
                  </div>
                )}

                <div className="mb-3 space-y-1.5 text-sm text-yimory-muted">
                  {uploads.length === 0 && (
                    <p>• กรุณาอัปโหลดรูปภาพอย่างน้อย 1 รูปก่อนยืนยันส่งงาน</p>
                  )}
                  {isUnlimitedPairs && uploads.length > 0 && (
                    <div className="rounded-xl border border-yimory-border bg-yimory-bg/80 px-3.5 py-2.5 text-xs sm:text-sm">
                      <div className="flex items-center justify-between font-semibold text-yimory-ink">
                        <span>
                          สรุปจำนวน: {uploads.length} รูป ({pairSummary.billablePairs} คู่ /{' '}
                          {pairSummary.billableFrames} กรอบ)
                        </span>
                        <span className="text-base font-bold text-yimory-coral tabular-nums">
                          ฿{pairSummary.promoPrice.toLocaleString('th-TH')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-yimory-muted">
                        รวมพิมพ์รูปและใส่กรอบขาวแล้ว (ยังไม่รวมค่าจัดส่งเริ่มต้น ฿50)
                        {pairSummary.savings > 0 && (
                          <span className="ml-1.5 font-semibold text-emerald-700">
                            • ประหยัด ฿{pairSummary.savings.toLocaleString('th-TH')}
                          </span>
                        )}
                      </p>
                    </div>
                  )}
                  {!isUnlimitedPairs && uploads.length > 0 && missingSlots.length > 0 && (
                    <p className="text-amber-800">
                      • อัปโหลดแล้ว {uploadedRequiredCount}/{requiredSlots.length} ช่อง (ยังขาดอีก{' '}
                      <strong>{missingSlots.length} ช่อง</strong> — สามารถกดส่งเท่าที่มีได้)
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

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitButtonClick}
                  className="btn-primary w-full py-3.5 text-base"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" />
                      กำลังยืนยันการส่งรูป...
                    </>
                  ) : (
                    <>
                      <Send className="h-5 w-5" />
                      ยืนยันส่งรูปให้ทีม YIMORY
                    </>
                  )}
                </button>
                <p className="mt-2.5 text-center text-xs sm:text-sm text-yimory-muted">
                  เมื่อกดยืนยันแล้ว ระบบจะล็อกข้อมูลเพื่อให้ทีมออกแบบเริ่มทำแบบให้ทันที
                </p>
              </div>
            )}
            </section>
          </ScrollReveal>
        </div>
      </main>

      {/* Upload / Slot Action Modal */}
      {activeSlot && (
        <UploadModal
          orderCode={order.order_code}
          token={token}
          slot={activeSlot}
          currentUpload={uploadsBySlotId.get(activeSlot.id)}
          customLabel={fieldValues[getSlotLabelFieldKey(activeSlot.slot_key)] ?? ''}
          allowEditLabel={!isUnlimitedPairs && slots.length > 1}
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
          onChangeLabel={(nextVal) =>
            handleChangeField(getSlotLabelFieldKey(activeSlot.slot_key), nextVal)
          }
        />
      )}

      {/* Pre-Submit Gentle Upsell / Odd-Count Confirmation Modal (4x6 Unlimited Pairs) */}
      {showPairUpsellModal && isUnlimitedPairs && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-yimory-ink/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={submitting ? undefined : () => setShowPairUpsellModal(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl animate-yimory-pop sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {pairSummary.isOdd ? (
              <>
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-yimory-sun-soft text-amber-700">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="text-center text-lg font-bold text-yimory-brown">
                  อีกแค่ 1 รูป ได้ครบ {pairSummary.billableFrames} กรอบพอดีเลยค่ะ!
                </h3>
                <p className="mt-2 text-center text-xs sm:text-sm leading-relaxed text-yimory-muted">
                  ตอนนี้คุณอัปโหลดแล้ว <strong>{uploads.length} รูป</strong> แต่ราคาขายเป็นคู่ (
                  {pairSummary.billableFrames} กรอบ ฿{pairSummary.promoPrice.toLocaleString('th-TH')})
                  เพิ่มอีก 1 รูปจะได้กรอบครบคู่คุ้มกว่าโดยไม่เสียเงินเพิ่มค่ะ 🤍
                </p>
                <div className="mt-5 flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setShowPairUpsellModal(false);
                      setExternalAddTrigger((n) => n + 1);
                    }}
                    className="btn-primary w-full py-3 text-sm font-semibold"
                  >
                    + เพิ่มอีก 1 รูปให้ครบ {pairSummary.billableFrames} กรอบ
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void performSubmit(true)}
                    className="btn-secondary w-full py-2.5 text-xs sm:text-sm"
                  >
                    {submitting ? 'กำลังส่งงาน...' : `ยืนยันส่ง ${uploads.length} รูปเท่าที่มี`}
                  </button>
                </div>
              </>
            ) : uploads.length === 2 ? (
              <>
                <div className="mb-2 flex justify-center">
                  <span className="inline-flex items-center gap-1 rounded-full bg-yimory-coral px-3 py-1 text-xs font-bold text-white">
                    ⭐ แพ็กเกจยอดนิยม • เพิ่มเพียง ฿90
                  </span>
                </div>
                <h3 className="text-center text-lg font-bold text-yimory-brown">
                  เพิ่มอีก 1 คู่เป็น 4 กรอบไหมคะ?
                </h3>
                <p className="mt-2 text-center text-xs sm:text-sm leading-relaxed text-yimory-muted">
                  จากตอนนี้ 2 กรอบ (฿99) เพิ่มอีก 2 รูปเป็น{' '}
                  <strong className="text-yimory-coral">4 กรอบ เพียง ฿189</strong>{' '}
                  (จากปกติ <span className="line-through">฿198</span> • ประหยัดทันที ฿9
                  และประหยัดค่าส่งในกล่องเดียวด้วยค่ะ 🤍)
                </p>
                <div className="mt-5 flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setShowPairUpsellModal(false);
                      setExternalAddTrigger((n) => n + 1);
                    }}
                    className="btn-primary w-full py-3 text-sm font-semibold"
                  >
                    ✨ เพิ่มอีก 2 รูป (รับโปร 4 กรอบ ฿189)
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void performSubmit(false)}
                    className="btn-secondary w-full py-2.5 text-xs sm:text-sm"
                  >
                    {submitting ? 'กำลังส่งงาน...' : 'ส่ง 2 กรอบ (฿99) เลย'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-2 flex justify-center">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                    🔥 โปรคู่ที่ 3 ลดแรงสุด เหลือ +฿80!
                  </span>
                </div>
                <h3 className="text-center text-lg font-bold text-yimory-brown">
                  เพิ่มอีก 1 คู่เป็น 6 กรอบ แค่ +฿80 เท่านั้น!
                </h3>
                <p className="mt-2 text-center text-xs sm:text-sm leading-relaxed text-yimory-muted">
                  จาก 4 กรอบ (฿189) อัปเกรดเป็นแพ็กเกจครอบครัว{' '}
                  <strong className="text-yimory-coral">6 กรอบ เพียง ฿269</strong>{' '}
                  (ประหยัดรวม ฿28 • คู่เพิ่มตกกรอบละ 40.- เท่านั้นค่ะ 🌷)
                </p>
                <div className="mt-5 flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setShowPairUpsellModal(false);
                      setExternalAddTrigger((n) => n + 1);
                    }}
                    className="btn-primary w-full py-3 text-sm font-semibold"
                  >
                    🔥 เพิ่มอีก 2 รูป (รับโปร 6 กรอบ ฿269)
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void performSubmit(false)}
                    className="btn-secondary w-full py-2.5 text-xs sm:text-sm"
                  >
                    {submitting ? 'กำลังส่งงาน...' : 'ส่ง 4 กรอบ (฿189) เลย'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Incomplete Photos Warning Pop-up */}
      {showIncompleteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/45 p-4 backdrop-blur-[2px]"
          onClick={submitting ? undefined : () => setShowIncompleteModal(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-yimory-sun-soft text-amber-700">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h3 className="text-center text-base font-semibold text-yimory-ink">
              ยังอัปโหลดรูปไม่ครบทุกช่อง ({uploadedRequiredCount}/{requiredSlots.length} ช่อง)
            </h3>
            <p className="mt-2 text-center text-xs leading-relaxed text-yimory-muted">
              คุณยังไม่ได้ใส่รูปในอีก {missingSlots.length} ช่อง หากต้องการให้ทีมออกแบบจัดวางเท่าที่มี
              หรือรอส่งเพิ่มเติมภายหลังในแชท สามารถกดยืนยันส่งได้เลยค่ะ
            </p>

            <div className="mt-3 max-h-28 overflow-y-auto rounded-xl border border-yimory-border bg-yimory-bg/70 px-3.5 py-2.5 text-xs text-yimory-ink">
              <p className="mb-1 font-medium text-yimory-muted">ช่องที่ยังว่าง:</p>
              <div className="flex flex-wrap gap-1.5">
                {missingSlots.map((s) => (
                  <span
                    key={s.id}
                    className="rounded-full bg-white px-2.5 py-0.5 text-[11px] ring-1 ring-yimory-border"
                  >
                    {s.label_display}
                  </span>
                ))}
              </div>
            </div>

            {submitError && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {submitError}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setShowIncompleteModal(false)}
                className="btn-secondary flex-1 py-2.5 text-xs"
              >
                กลับไปอัปโหลดเพิ่ม
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void performSubmit(true)}
                className="btn-primary flex-1 py-2.5 text-xs"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    กำลังส่งงาน...
                  </>
                ) : (
                  'ยืนยันส่งเท่าที่มี'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rainbow Confetti Celebration Overlay */}
      <MotionConfettiOverlay active={showSuccessModal} />

      {/* Post-Submit Success Pop-up with YIMORY Logo, Confetti, Messenger & LINE OA */}
      {showSuccessModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/45 p-4 backdrop-blur-[2px]"
          onClick={() => setShowSuccessModal(false)}
        >
          <div
            className="relative w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-2xl animate-yimory-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowSuccessModal(false)}
              className="absolute right-4 top-4 rounded-full p-1.5 text-yimory-muted transition hover:bg-yimory-sand active:scale-95"
              aria-label="ปิด"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="mx-auto mb-3 flex flex-col items-center justify-center gap-2.5">
              <YimoryLogo variant="full" size="md" />
              <AnimatedCheckmark size="md" />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 py-1 text-sm font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              ส่งรูปเรียบร้อยแล้ว! 🎉
            </div>

            <h3 className="mt-3 text-lg font-semibold text-yimory-brown">
              {customerName
                ? `ขอบคุณค่ะ คุณ ${customerName}`
                : 'ขอบคุณที่ไว้วางใจ YIMORY ค่ะ'}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-yimory-muted">
              เราได้รับรูปภาพของออเดอร์{' '}
              <strong className="text-yimory-ink">{order.order_code}</strong> เรียบร้อยแล้ว
              สามารถกดปุ่มด้านล่างเพื่อแจ้งแอดมินและแชทต่อได้เลยค่ะ
            </p>

            <div className="mt-4">
              <button
                type="button"
                onClick={handleCopyReplyCode}
                className="btn-secondary w-full py-2.5 text-xs"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    คัดลอกรหัสออเดอร์ ({order.order_code}) แล้ว
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    คัดลอกรหัสออเดอร์ ({order.order_code})
                  </>
                )}
              </button>
            </div>

            <div className="mt-3 space-y-2.5">
              <a
                href={MESSENGER_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#0084FF] px-5 py-3 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:scale-[1.02] hover:bg-[#0073E6] hover:shadow-md active:scale-[0.96]"
              >
                <MessageCircle className="h-4 w-4" />
                แชทต่อทาง Facebook Messenger
              </a>
              <a
                href={LINE_OA_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#06C755] px-5 py-3 text-sm font-medium text-white shadow-sm transition-all duration-200 hover:scale-[1.02] hover:bg-[#05B34C] hover:shadow-md active:scale-[0.96]"
              >
                <MessageCircle className="h-4 w-4" />
                แชทต่อทาง LINE OA
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
