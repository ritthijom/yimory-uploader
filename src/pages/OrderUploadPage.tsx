import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  MessageCircle,
  Plus,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatedCheckmark } from '../components/AnimatedCheckmark';
import { CustomerBundleHub, type BundleItemState } from '../components/CustomerBundleHub';
import { FirstYear12mWizard } from '../components/FirstYear12mWizard';
import { InAppBrowserBanner } from '../components/InAppBrowserBanner';
import { ProofReviewCard } from '../components/ProofReviewCard';
import { ScrollReveal } from '../components/ScrollReveal';
import { MotionConfettiOverlay } from '../components/ui/motion-confetti';
import { UnlimitedPairWizard } from '../components/UnlimitedPairWizard';
import { UploadModal } from '../components/UploadModal';
import { YimoryLoader } from '../components/YimoryLoader';
import { YimoryLogo } from '../components/YimoryLogo';
import {
  addCustomerOrderItem,
  fetchCustomerOrder,
  patchCustomerOrder,
  submitCustomerOrder,
  swapOrderSlots,
} from '../lib/api';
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

function buildInitialBundleItemState(data: CustomerOrderPayload): BundleItemState {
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

  return {
    payload: data,
    selectedVariant: mergedVariant,
    fieldValues: mergedFields,
    uploads: data.uploads ?? [],
    saveState: 'idle',
  };
}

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
  const [bundleItemsState, setBundleItemsState] = useState<BundleItemState[]>([]);

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saveTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<{
    selected_variant: Record<string, string>;
    field_values: Record<string, string>;
  } | null>(null);
  const bundleSaveTimersRef = useRef<Map<string, number>>(new Map());
  const bundleDraftsRef = useRef<
    Map<
      string,
      {
        selected_variant: Record<string, string>;
        field_values: Record<string, string>;
      }
    >
  >(new Map());

  const [activeSlot, setActiveSlot] = useState<ProductSlot | null>(null);
  const [activeBundleSlotTarget, setActiveBundleSlotTarget] = useState<{
    itemOrderCode: string;
    slot: ProductSlot;
  } | null>(null);
  const [swapSourceSlotId, setSwapSourceSlotId] = useState<string | null>(null);
  const [bundleSwapState, setBundleSwapState] = useState<{
    itemOrderCode: string;
    slotId: string;
  } | null>(null);
  const [swapping, setSwapping] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [addingExtraItem, setAddingExtraItem] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

  const reloadCustomerOrder = useCallback(async () => {
    if (!orderCode || !token) return;
    const data = await fetchCustomerOrder(orderCode, token);
    setPayload(data);
    setUploads(data.uploads);
  }, [orderCode, token]);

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
        if (data.bundle_items && data.bundle_items.length >= 2) {
          setBundleItemsState(data.bundle_items.map(buildInitialBundleItemState));
        } else {
          setBundleItemsState([]);
        }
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
      for (const timer of bundleSaveTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const isBundle = bundleItemsState.length >= 2;

  const flushBundleItemSave = useCallback(
    async (itemOrderCode: string) => {
      const draft = bundleDraftsRef.current.get(itemOrderCode);
      if (!draft || !token) return;
      const existingTimer = bundleSaveTimersRef.current.get(itemOrderCode);
      if (existingTimer) {
        window.clearTimeout(existingTimer);
        bundleSaveTimersRef.current.delete(itemOrderCode);
      }
      bundleDraftsRef.current.delete(itemOrderCode);
      setBundleItemsState((prev) =>
        prev.map((it) =>
          it.payload.order.order_code === itemOrderCode ? { ...it, saveState: 'saving' } : it,
        ),
      );
      try {
        const { order } = await patchCustomerOrder(itemOrderCode, token, {
          selected_variant: draft.selected_variant,
          field_values: draft.field_values,
          customer_note: draft.field_values.customer_note ?? null,
        });
        setBundleItemsState((prev) =>
          prev.map((it) =>
            it.payload.order.order_code === itemOrderCode
              ? { ...it, payload: { ...it.payload, order }, saveState: 'saved' }
              : it,
          ),
        );
      } catch {
        setBundleItemsState((prev) =>
          prev.map((it) =>
            it.payload.order.order_code === itemOrderCode ? { ...it, saveState: 'error' } : it,
          ),
        );
      }
    },
    [token],
  );

  const scheduleBundleItemSave = useCallback(
    (
      itemOrderCode: string,
      nextVariant: Record<string, string>,
      nextFields: Record<string, string>,
    ) => {
      bundleDraftsRef.current.set(itemOrderCode, {
        selected_variant: nextVariant,
        field_values: nextFields,
      });
      setBundleItemsState((prev) =>
        prev.map((it) =>
          it.payload.order.order_code === itemOrderCode ? { ...it, saveState: 'saving' } : it,
        ),
      );
      const existingTimer = bundleSaveTimersRef.current.get(itemOrderCode);
      if (existingTimer) window.clearTimeout(existingTimer);
      const nextTimer = window.setTimeout(() => {
        void flushBundleItemSave(itemOrderCode);
      }, 650);
      bundleSaveTimersRef.current.set(itemOrderCode, nextTimer);
    },
    [flushBundleItemSave],
  );

  const flushAllBundleSaves = useCallback(async () => {
    const pendingCodes = Array.from(bundleDraftsRef.current.keys());
    await Promise.all([
      flushAutoSave(),
      ...pendingCodes.map((code) => flushBundleItemSave(code)),
    ]);
  }, [flushAutoSave, flushBundleItemSave]);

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

  const readOnly = payload
    ? payload.order.status !== 'PENDING_UPLOAD' && payload.order.status !== 'PENDING_PAYMENT'
    : true;
  const isUnlimitedPairs = isUnlimitedPairProduct(payload?.product);
  const pairSummary = useMemo(
    () => calculateFrame4x6Summary(uploads.length, payload?.product),
    [uploads.length, payload?.product],
  );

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

  const handleBundleChangeVariant = (itemOrderCode: string, key: string, value: string) => {
    setBundleItemsState((prev) =>
      prev.map((it) => {
        if (it.payload.order.order_code !== itemOrderCode) return it;
        const nextVariant = { ...it.selectedVariant, [key]: value };
        scheduleBundleItemSave(itemOrderCode, nextVariant, it.fieldValues);
        return { ...it, selectedVariant: nextVariant };
      }),
    );
  };

  const handleBundleChangeVariantsBatch = (
    itemOrderCode: string,
    updates: Record<string, string>,
  ) => {
    setBundleItemsState((prev) =>
      prev.map((it) => {
        if (it.payload.order.order_code !== itemOrderCode) return it;
        const nextVariant = { ...it.selectedVariant, ...updates };
        scheduleBundleItemSave(itemOrderCode, nextVariant, it.fieldValues);
        return { ...it, selectedVariant: nextVariant };
      }),
    );
  };

  const handleBundleChangeField = (itemOrderCode: string, key: string, value: string) => {
    setBundleItemsState((prev) =>
      prev.map((it) => {
        if (it.payload.order.order_code !== itemOrderCode) return it;
        const nextFields = { ...it.fieldValues, [key]: value };
        scheduleBundleItemSave(itemOrderCode, it.selectedVariant, nextFields);
        return { ...it, fieldValues: nextFields };
      }),
    );
  };

  const handleBundleChangeFieldsBatch = (
    itemOrderCode: string,
    updates: Record<string, string>,
  ) => {
    setBundleItemsState((prev) =>
      prev.map((it) => {
        if (it.payload.order.order_code !== itemOrderCode) return it;
        const nextFields = { ...it.fieldValues, ...updates };
        scheduleBundleItemSave(itemOrderCode, it.selectedVariant, nextFields);
        return { ...it, fieldValues: nextFields };
      }),
    );
  };

  const handleBundleChangeShipping = (
    key: 'shipping_name' | 'shipping_phone' | 'shipping_address',
    val: string,
  ) => {
    const nextPrimaryFields = { ...fieldValues, [key]: val };
    setFieldValues(nextPrimaryFields);
    // Keep primary item in bundleItemsState aligned too and save through primary order (which syncs to siblings)
    setBundleItemsState((prev) =>
      prev.map((it) =>
        it.payload.order.order_code === orderCode
          ? { ...it, fieldValues: { ...it.fieldValues, [key]: val } }
          : it,
      ),
    );
    const primaryItem = bundleItemsState.find((it) => it.payload.order.order_code === orderCode);
    scheduleAutoSave(primaryItem?.selectedVariant ?? selectedVariant, nextPrimaryFields);
  };

  const handleBundleSelectSlot = async (itemOrderCode: string, slot: ProductSlot) => {
    if (bundleSwapState && bundleSwapState.itemOrderCode === itemOrderCode) {
      if (bundleSwapState.slotId === slot.id) {
        setBundleSwapState(null);
        return;
      }
      setSwapping(true);
      setSubmitError(null);
      try {
        const { uploads: updatedUploads } = await swapOrderSlots(
          itemOrderCode,
          token,
          bundleSwapState.slotId,
          slot.id,
        );
        setBundleItemsState((prev) =>
          prev.map((it) =>
            it.payload.order.order_code === itemOrderCode ? { ...it, uploads: updatedUploads } : it,
          ),
        );
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถสลับตำแหน่งรูปได้');
      } finally {
        setSwapping(false);
        setBundleSwapState(null);
      }
      return;
    }

    setActiveBundleSlotTarget({ itemOrderCode, slot });
  };

  const handleCustomerAddItem = async (productId?: string) => {
    if (!orderCode || !token || readOnly || addingExtraItem) return;
    setAddingExtraItem(true);
    setSubmitError(null);
    try {
      await flushAllBundleSaves();
      await addCustomerOrderItem(orderCode, token, { productId });
      const refreshed = await fetchCustomerOrder(orderCode, token);
      setPayload(refreshed);
      setUploads(refreshed.uploads);
      if (refreshed.bundle_items && refreshed.bundle_items.length >= 2) {
        setBundleItemsState(refreshed.bundle_items.map(buildInitialBundleItemState));
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถเพิ่มชิ้นงานได้ กรุณาลองอีกครั้ง');
    } finally {
      setAddingExtraItem(false);
    }
  };

  const performBundleSubmit = async (allowIncomplete: boolean) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      await flushAllBundleSaves();
      const { order } = await submitCustomerOrder(orderCode, token, allowIncomplete);
      setPayload((prev) => (prev ? { ...prev, order } : prev));
      setBundleItemsState((prev) =>
        prev.map((it) => ({
          ...it,
          payload: {
            ...it.payload,
            order: { ...it.payload.order, status: order.status, submitted_at: order.submitted_at },
          },
        })),
      );
      setShowSuccessModal(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถยืนยันส่งงานได้');
    } finally {
      setSubmitting(false);
    }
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
      setShowSuccessModal(true);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ไม่สามารถยืนยันส่งงานได้');
    } finally {
      setSubmitting(false);
    }
  };

  const totalBundleUploads = isBundle
    ? bundleItemsState.reduce((sum, it) => sum + it.uploads.length, 0)
    : uploads.length;

  const handleCopyReplyCode = async () => {
    if (!payload) return;
    const customerLabel = payload.order.customer_name
      ? ` (คุณ ${payload.order.customer_name})`
      : '';
    const extraDetail = isBundle
      ? ` • รวม ${bundleItemsState.length} ชิ้นงาน (${totalBundleUploads} รูป)`
      : isUnlimitedPairs
        ? ` • ${uploads.length} รูป (${pairSummary.billablePairs} คู่ / ${pairSummary.billableFrames} กรอบ ฿${pairSummary.promoPrice.toLocaleString('th-TH')})`
        : '';
    const text = `ส่งรูปเรียบร้อยแล้วค่ะ${customerLabel} รหัสออเดอร์: ${payload.order.order_code}${extraDetail}`;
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
          <AlertCircle className="mx-auto mb-3 h-8 w-8 text-[#C65137]" />
          <h1 className="text-base font-bold text-[#302D2B]">ไม่สามารถเปิดหน้าอัปโหลดได้</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#78726D]">{loadError}</p>
          <p className="mt-3 text-xs text-[#78726D]">
            หากลิงก์หมดอายุหรือเปิดไม่ได้ ทักแอดมินเพื่อขอลิงก์อัปโหลดใหม่ได้ทันทีค่ะ
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <a
              href={LINE_OA_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#06C755] px-4 text-sm font-semibold text-white"
            >
              <MessageCircle className="h-4 w-4" />
              ขอลิงก์ใหม่ทาง LINE OA
            </a>
            <a
              href={MESSENGER_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#0084FF] px-4 text-sm font-semibold text-white"
            >
              <MessageCircle className="h-4 w-4" />
              ขอลิงก์ใหม่ทาง Facebook Messenger
            </a>
          </div>
        </div>
      </div>
    );
  }

  const { order, product, slots, fields } = payload;
  const customerName = order.customer_name?.trim();

  return (
    <div className="min-h-screen pb-16">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-yimory-border/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <YimoryLogo variant="horizontal" size="sm" />
            <span className="hidden h-4 w-px bg-yimory-border sm:inline-block" />
            <span className="hidden truncate text-xs text-yimory-muted sm:inline-block">
              {isBundle ? `ออเดอร์รวม ${bundleItemsState.length} ชิ้นงาน` : product.name}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <span className="rounded-full bg-[#F5F3F0] px-2.5 py-1 font-mono text-[11px] font-semibold tracking-wide text-[#302D2B] sm:text-xs">
              {order.order_code}
            </span>
            <button
              type="button"
              onClick={() => setShowHelpModal(true)}
              aria-label="ช่วยเหลือ"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-[#EAE8E5] bg-white px-2.5 text-xs font-semibold text-[#302D2B] transition hover:bg-[#FAF9F7] active:scale-95 sm:px-3"
            >
              <HelpCircle className="h-4 w-4 text-[#C65137]" />
              <span className="hidden min-[380px]:inline">ช่วยเหลือ</span>
            </button>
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
            <div className="mb-6 rounded-2xl border border-[#C5E9D6] bg-[#E5F6ED]/75 p-5 text-[#146145] shadow-soft">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3">
                    <AnimatedCheckmark size="md" />
                    <div className="space-y-2">
                      <h2 className="text-base font-bold text-[#146145]">
                        {isBundle
                          ? `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับครบทั้ง ${bundleItemsState.length} ชิ้นงาน (${totalBundleUploads} รูป) แล้วค่ะ`
                          : isUnlimitedPairs
                            ? `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปทั้ง ${uploads.length} รูปแล้วค่ะ`
                            : uploads.length >= slots.length && slots.length > 0
                              ? slots.length === 1
                                ? 'ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปของคุณเรียบร้อยแล้วค่ะ'
                                : `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปครบทั้ง ${slots.length} รูปแล้วค่ะ`
                              : `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปทั้ง ${uploads.length} รูปแล้วค่ะ`}
                      </h2>
                      <ul className="space-y-1.5 text-xs leading-relaxed text-[#146145]/90 sm:text-sm">
                        <li>
                          <strong>จัดแบบให้ตรวจ 3–5 วัน</strong>{' '}
                          ทีมงานจะไดคัทรูปด้วยโปรแกรมและส่งแบบให้ตรวจทางแชทก่อนพิมพ์
                        </li>
                        <li>
                          <strong>ผลิตกรอบอีก 3–5 วัน</strong>{' '}
                          หลังจากคุณยืนยันแบบแล้ว งานจะเข้าคิวพิมพ์และไดคัทจริง
                        </li>
                        <li>
                          <strong>เมื่อจัดส่งแล้ว</strong>{' '}
                          เราจะแจ้งเลขพัสดุทั้งทางแชทและในลิงก์อัปโหลดรูปเดิมค่ะ
                        </li>
                      </ul>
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

                <div className="flex flex-wrap gap-2.5 border-t border-[#C5E9D6] pt-3.5">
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

        {/* Swap Mode Banner (shown here only for unlimited_pairs; 4-step wizard renders its own inline banner) */}
        {swapSourceSlotId && isUnlimitedPairs && (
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

        {isBundle ? (
          <CustomerBundleHub
            token={token}
            items={bundleItemsState}
            readOnly={readOnly}
            submitting={submitting}
            submitError={submitError}
            swapState={bundleSwapState}
            swapping={swapping}
            shippingValues={{
              shipping_name: fieldValues.shipping_name ?? '',
              shipping_phone: fieldValues.shipping_phone ?? '',
              shipping_address: fieldValues.shipping_address ?? '',
            }}
            onChangeShipping={handleBundleChangeShipping}
            onSelectSlot={(code, slot) => void handleBundleSelectSlot(code, slot)}
            onStartSwap={(code, slotId) => setBundleSwapState({ itemOrderCode: code, slotId })}
            onCancelSwap={() => setBundleSwapState(null)}
            onChangeVariant={handleBundleChangeVariant}
            onChangeVariantsBatch={handleBundleChangeVariantsBatch}
            onChangeField={handleBundleChangeField}
            onChangeFieldsBatch={handleBundleChangeFieldsBatch}
            onRetrySave={(code) => void flushBundleItemSave(code)}
            onSlotsExpanded={(code, nextSlots) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === code
                    ? { ...it, payload: { ...it.payload, slots: nextSlots } }
                    : it,
                ),
              );
            }}
            onBatchUploaded={(code, newUploads) => {
              setBundleItemsState((prev) =>
                prev.map((it) => {
                  if (it.payload.order.order_code !== code) return it;
                  const nextMap = new Map(it.uploads.map((u) => [u.slot_id, u]));
                  for (const u of newUploads) nextMap.set(u.slot_id, u);
                  return { ...it, uploads: Array.from(nextMap.values()) };
                }),
              );
            }}
            onUploadDeleted={(code, slotId) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === code
                    ? { ...it, uploads: it.uploads.filter((u) => u.slot_id !== slotId) }
                    : it,
                ),
              );
            }}
            onClearedAllUploads={(code) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === code ? { ...it, uploads: [] } : it,
                ),
              );
            }}
            onConfirmSubmitBundle={(allowIncomplete) => {
              if (submitting || totalBundleUploads === 0) return;
              void performBundleSubmit(allowIncomplete);
            }}
            addingItem={addingExtraItem}
            onAddMoreItem={handleCustomerAddItem}
          />
        ) : isUnlimitedPairs ? (
          <div className="mx-auto max-w-2xl relative">
            {swapping && (
              <div className="fixed inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[1px]">
                <YimoryLoader compact message="กำลังสลับตำแหน่งรูป..." />
              </div>
            )}
            <UnlimitedPairWizard
              orderCode={order.order_code}
              token={token}
              product={payload.product}
              slots={slots}
              uploads={uploads}
              uploadsBySlotId={uploadsBySlotId}
              duplicateHashes={duplicateHashes}
              fieldValues={fieldValues}
              readOnly={readOnly}
              saveState={saveState}
              swapSourceSlotId={swapSourceSlotId}
              submitting={submitting}
              submitError={submitError}
              onRetrySave={() => void flushAutoSave()}
              onSelectEmptySlot={(slot) => setActiveSlot(slot)}
              onStartSwap={(slotId) => setSwapSourceSlotId(slotId)}
              onSwapWithTarget={(slot) => void handleSelectSlot(slot)}
              onChangeField={handleChangeField}
              onChangeFieldsBatch={handleChangeFieldsBatch}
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
              onUploadDeleted={(slotId) => {
                setUploads((prev) => prev.filter((u) => u.slot_id !== slotId));
              }}
              onConfirmSubmit={(allowIncomplete) => {
                if (submitting || uploads.length === 0) return;
                void performSubmit(allowIncomplete);
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <FirstYear12mWizard
              orderCode={order.order_code}
              token={token}
              product={product}
              slots={slots}
              fields={fields}
              uploads={uploads}
              uploadsBySlotId={uploadsBySlotId}
              duplicateHashes={duplicateHashes}
              selectedVariant={selectedVariant}
              fieldValues={fieldValues}
              readOnly={readOnly}
              saveState={saveState}
              swapSourceSlotId={swapSourceSlotId}
              swapping={swapping}
              submitting={submitting}
              submitError={submitError}
              onRetrySave={() => void flushAutoSave()}
              onRefreshOrder={reloadCustomerOrder}
              onSelectSlot={(slot) => void handleSelectSlot(slot)}
              onCancelSwap={() => setSwapSourceSlotId(null)}
              onChangeVariant={handleChangeVariant}
              onChangeVariantsBatch={handleChangeVariantsBatch}
              onChangeField={handleChangeField}
              onChangeFieldsBatch={handleChangeFieldsBatch}
              onBatchUploaded={(newUploads) => {
                setUploads((prev) => {
                  const nextMap = new Map(prev.map((u) => [u.slot_id, u]));
                  for (const u of newUploads) {
                    nextMap.set(u.slot_id, u);
                  }
                  return Array.from(nextMap.values());
                });
              }}
              onClearedAllUploads={() => setUploads([])}
              onConfirmSubmit={(allowIncomplete) => {
                if (submitting || uploads.length === 0) return;
                void performSubmit(allowIncomplete);
              }}
            />

            {!readOnly && (
              <div className="mx-auto max-w-2xl rounded-2xl border border-dashed border-[#C65137]/40 bg-[#FDF6F4]/60 p-3.5 text-center">
                <p className="text-xs font-semibold text-[#5A544F]">
                  ต้องการทำ {product.name} เพิ่มอีกชิ้นในออเดอร์เดียวกัน?
                </p>
                <button
                  type="button"
                  disabled={addingExtraItem}
                  onClick={() => void handleCustomerAddItem(product.id)}
                  className="mt-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-[#C65137]/50 bg-white px-4 text-xs font-bold text-[#C65137] shadow-xs transition hover:bg-[#C65137] hover:text-white active:scale-95 disabled:opacity-50"
                >
                  {addingExtraItem ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      กำลังเพิ่มชิ้นงาน...
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      เพิ่มอีก 1 ชิ้นในลิงก์นี้
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Upload / Slot Action Modal (Single Item) */}
      {!isBundle && activeSlot && (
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

      {/* Upload / Slot Action Modal (Multi-Item Bundle) */}
      {isBundle && activeBundleSlotTarget && (() => {
        const targetItem = bundleItemsState.find(
          (it) => it.payload.order.order_code === activeBundleSlotTarget.itemOrderCode,
        );
        if (!targetItem) return null;
        const targetUploadsMap = new Map(targetItem.uploads.map((u) => [u.slot_id, u]));
        const curUpload = targetUploadsMap.get(activeBundleSlotTarget.slot.id);
        const dupCounts = new Map<string, number>();
        for (const u of targetItem.uploads) {
          dupCounts.set(u.file_hash, (dupCounts.get(u.file_hash) ?? 0) + 1);
        }
        const isDup = Boolean(curUpload && (dupCounts.get(curUpload.file_hash) ?? 0) > 1);
        const targetIsUnlim = isUnlimitedPairProduct(targetItem.payload.product);
        const targetCode = targetItem.payload.order.order_code;

        return (
          <UploadModal
            orderCode={targetCode}
            token={token}
            slot={activeBundleSlotTarget.slot}
            currentUpload={curUpload}
            customLabel={
              targetItem.fieldValues[getSlotLabelFieldKey(activeBundleSlotTarget.slot.slot_key)] ??
              ''
            }
            allowEditLabel={!targetIsUnlim && targetItem.payload.slots.length > 1}
            isDuplicate={isDup}
            readOnly={readOnly}
            canSwap={targetItem.payload.slots.length > 1}
            onClose={() => setActiveBundleSlotTarget(null)}
            onUploaded={(newUpload) => {
              setBundleItemsState((prev) =>
                prev.map((it) => {
                  if (it.payload.order.order_code !== targetCode) return it;
                  const filtered = it.uploads.filter((u) => u.slot_id !== newUpload.slot_id);
                  return { ...it, uploads: [...filtered, newUpload] };
                }),
              );
            }}
            onDeleted={(slotId) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === targetCode
                    ? { ...it, uploads: it.uploads.filter((u) => u.slot_id !== slotId) }
                    : it,
                ),
              );
            }}
            onStartSwap={(slotId) => setBundleSwapState({ itemOrderCode: targetCode, slotId })}
            onChangeLabel={(nextVal) =>
              handleBundleChangeField(
                targetCode,
                getSlotLabelFieldKey(activeBundleSlotTarget.slot.slot_key),
                nextVal,
              )
            }
          />
        );
      })()}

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

            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F3EC] px-3.5 py-1 text-sm font-semibold text-[#52866A]">
              <CheckCircle2 className="h-4 w-4" />
              ส่งรูปเรียบร้อยแล้ว 💛
            </div>

            <h3 className="mt-3 text-lg font-bold text-[#302D2B]">
              {isBundle
                ? `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับครบทั้ง ${bundleItemsState.length} ชิ้นงาน (${totalBundleUploads} รูป) แล้วค่ะ`
                : isUnlimitedPairs
                  ? `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปทั้ง ${uploads.length} รูปแล้วค่ะ`
                  : uploads.length >= slots.length && slots.length > 0
                    ? slots.length === 1
                      ? 'ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปของคุณเรียบร้อยแล้วค่ะ'
                      : `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปครบทั้ง ${slots.length} รูปแล้วค่ะ`
                    : `ขอบคุณที่ส่งรูปให้ YIMORY นะคะ เราได้รับรูปทั้ง ${uploads.length} รูปแล้วค่ะ`}
            </h3>
            <div className="mt-3 space-y-2 rounded-2xl bg-[#FAF9F7] p-3.5 text-left text-xs leading-relaxed text-[#5A544F]">
              <p>
                <strong className="text-[#302D2B]">จัดแบบให้ตรวจ 3–5 วัน</strong>{' '}
                ทีมงานจะไดคัทรูปด้วยโปรแกรมและส่งแบบให้ตรวจทางแชทก่อนพิมพ์
              </p>
              <p>
                <strong className="text-[#302D2B]">ผลิตกรอบอีก 3–5 วัน</strong>{' '}
                หลังจากคุณยืนยันแบบแล้ว งานจะเข้าคิวพิมพ์และไดคัทจริง
              </p>
              <p>
                <strong className="text-[#302D2B]">เมื่อจัดส่งแล้ว</strong>{' '}
                เราจะแจ้งเลขพัสดุทั้งทางแชทและในลิงก์อัปโหลดรูปเดิมค่ะ
              </p>
            </div>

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
      {/* Help Modal */}
      {showHelpModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setShowHelpModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="ความช่วยเหลือการส่งรูปภาพ"
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#302D2B]">คำแนะนำการส่งรูปให้ YIMORY</h3>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                aria-label="ปิดหน้าต่างช่วยเหลือ"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#78726D] hover:bg-[#F5F3F0]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="space-y-2 rounded-2xl bg-[#FAF9F7] p-4 text-xs leading-relaxed text-[#5A544F]">
              <li>
                •{' '}
                {isBundle ? (
          <CustomerBundleHub
            token={token}
            items={bundleItemsState}
            readOnly={readOnly}
            submitting={submitting}
            submitError={submitError}
            swapState={bundleSwapState}
            swapping={swapping}
            shippingValues={{
              shipping_name: fieldValues.shipping_name ?? '',
              shipping_phone: fieldValues.shipping_phone ?? '',
              shipping_address: fieldValues.shipping_address ?? '',
            }}
            onChangeShipping={handleBundleChangeShipping}
            onSelectSlot={(code, slot) => void handleBundleSelectSlot(code, slot)}
            onStartSwap={(code, slotId) => setBundleSwapState({ itemOrderCode: code, slotId })}
            onCancelSwap={() => setBundleSwapState(null)}
            onChangeVariant={handleBundleChangeVariant}
            onChangeVariantsBatch={handleBundleChangeVariantsBatch}
            onChangeField={handleBundleChangeField}
            onChangeFieldsBatch={handleBundleChangeFieldsBatch}
            onRetrySave={(code) => void flushBundleItemSave(code)}
            onSlotsExpanded={(code, nextSlots) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === code
                    ? { ...it, payload: { ...it.payload, slots: nextSlots } }
                    : it,
                ),
              );
            }}
            onBatchUploaded={(code, newUploads) => {
              setBundleItemsState((prev) =>
                prev.map((it) => {
                  if (it.payload.order.order_code !== code) return it;
                  const nextMap = new Map(it.uploads.map((u) => [u.slot_id, u]));
                  for (const u of newUploads) nextMap.set(u.slot_id, u);
                  return { ...it, uploads: Array.from(nextMap.values()) };
                }),
              );
            }}
            onUploadDeleted={(code, slotId) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === code
                    ? { ...it, uploads: it.uploads.filter((u) => u.slot_id !== slotId) }
                    : it,
                ),
              );
            }}
            onClearedAllUploads={(code) => {
              setBundleItemsState((prev) =>
                prev.map((it) =>
                  it.payload.order.order_code === code ? { ...it, uploads: [] } : it,
                ),
              );
            }}
            onConfirmSubmitBundle={(allowIncomplete) => {
              if (submitting || totalBundleUploads === 0) return;
              void performBundleSubmit(allowIncomplete);
            }}
            addingItem={addingExtraItem}
            onAddMoreItem={handleCustomerAddItem}
          />
        ) : isUnlimitedPairs ? (
                  <>
                    <strong className="text-[#302D2B]">เพิ่มรูปได้เป็นคู่ (2, 4, 6… กรอบ):</strong>{' '}
                    เลือกรูปหลายรูปพร้อมกันได้เลย แนวตั้ง/แนวนอนปรับอัตโนมัติและแตะครอปได้ค่ะ
                  </>
                ) : product.layout_type === 'grid_ring' ? (
                  <>
                    <strong className="text-[#302D2B]">เตรียมรูป {slots.length} รูป:</strong>{' '}
                    รูปหลักตรงกลาง 1 รูป (แนะนำเต็มตัว) + รูปอายุ 1–12 เดือน เดือนละ 1 รูป
                  </>
                ) : slots.length <= 1 ? (
                  <>
                    <strong className="text-[#302D2B]">เตรียมรูปชัด 1 รูป:</strong>{' '}
                    เลือกภาพที่เห็นใบหน้าหรือองค์ประกอบชัดเจน แสงไม่ย้อนค่ะ
                  </>
                ) : (
                  <>
                    <strong className="text-[#302D2B]">เตรียมรูป {slots.length} รูป:</strong>{' '}
                    เลือกทีละช่องหรือเลือกหลายรูปพร้อมกันได้เลยค่ะ
                  </>
                )}
              </li>
              <li>
                • <strong className="text-[#302D2B]">แก้ไขได้ตลอด:</strong>{' '}
                แตะที่รูปที่ใส่แล้วเพื่อดูภาพใหญ่ เปลี่ยนรูป สลับตำแหน่ง หรือนำออกโดยไม่ต้องเริ่มใหม่
              </li>
              <li>
                • <strong className="text-[#302D2B]">บันทึกอัตโนมัติ:</strong>{' '}
                รูปและข้อความที่ใส่ไว้จะบันทึกทันที ปิดหน้าแล้วเปิดลิงก์เดิมกลับมาทำต่อได้ค่ะ
              </li>
            </ul>
            <div className="mt-4 space-y-2">
              <a
                href={LINE_OA_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#06C755] px-4 text-sm font-semibold text-white"
              >
                <MessageCircle className="h-4 w-4" />
                ทักแอดมินทาง LINE OA
              </a>
              <a
                href={MESSENGER_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#0084FF] px-4 text-sm font-semibold text-white"
              >
                <MessageCircle className="h-4 w-4" />
                ทักแอดมินทาง Facebook Messenger
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
