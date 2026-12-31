import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CloudOff,
  Copy,
  Flame,
  ImagePlus,
  Images,
  Loader2,
  MapPin,
  Minus,
  Pencil,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  RefreshCw,
  RotateCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  confirmSlotUpload,
  deleteSlotUpload,
  duplicateOrderSlot,
  ensureOrderSlots,
  requestUploadPresignedUrls,
} from '../lib/api';
import {
  DEFAULT_SHIPPING_FEE_THB,
  getFrameImageStyle,
  isCropModified,
  resolveFrameTransform,
  serializeFrameCrop,
  type FrameOrientation,
  type FrameTransform,
} from '../lib/frameCrop';
import {
  LOW_RES_THRESHOLD_PX,
  processImageForUpload,
  uploadBlobToPresignedUrl,
} from '../lib/imageUtils';
import {
  buildPairPricingTable,
  calculateFrame4x6Summary,
  getPairPromoPrice,
  getPairSavings,
} from '../lib/pairPricing';
import type { OrderUpload, ProductSlot } from '../types/domain';
import { FrameCropModal } from './FrameCropModal';

export type WizardStep = 1 | 2 | 3;

interface FailedUploadItem {
  id: string;
  file: File;
  targetSlotId: string;
  error: string;
}

interface PendingOverSelect {
  files: File[];
  remainingEmpty: number;
  neededEvenFrames: number;
  currentFrames: number;
}

interface UnlimitedPairWizardProps {
  orderCode: string;
  token: string;
  product?: import('../types/domain').Product;
  slots: ProductSlot[];
  uploads: OrderUpload[];
  uploadsBySlotId: Map<string, OrderUpload>;
  duplicateHashes: Set<string>;
  fieldValues: Record<string, string>;
  readOnly: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  swapSourceSlotId: string | null;
  submitting: boolean;
  submitError: string | null;
  onRetrySave: () => void;
  onSelectEmptySlot: (slot: ProductSlot) => void;
  onStartSwap: (slotId: string) => void;
  onSwapWithTarget: (slot: ProductSlot) => void;
  onChangeField: (key: string, value: string) => void;
  onChangeFieldsBatch: (updates: Record<string, string>) => void;
  onSlotsExpanded: (nextSlots: ProductSlot[]) => void;
  onBatchUploaded: (newUploads: OrderUpload[]) => void;
  onUploadDeleted: (slotId: string) => void;
  onConfirmSubmit: (allowIncomplete: boolean) => void;
  /** Optional demo overrides for local preview without live R2 */
  onDemoAddPhotos?: (count: number) => void;
  onDemoDuplicateSlot?: (sourceSlotId: string, targetSlotId: string) => void;
  onDemoDeleteSlot?: (slotId: string) => void;
}

function formatBaht(n: number): string {
  return Math.round(n).toLocaleString('th-TH');
}

function parseInitialFrameCount(fieldValues: Record<string, string>): number {
  const raw = parseInt(fieldValues.initial_frame_count ?? '', 10);
  if (!Number.isFinite(raw) || raw < 2) return 2;
  return Math.max(2, Math.ceil(raw / 2) * 2);
}

export function UnlimitedPairWizard({
  orderCode,
  token,
  product,
  slots,
  uploads,
  uploadsBySlotId,
  duplicateHashes,
  fieldValues,
  readOnly,
  saveState,
  swapSourceSlotId,
  submitting,
  submitError,
  onRetrySave,
  onSelectEmptySlot,
  onStartSwap,
  onSwapWithTarget,
  onChangeField,
  onChangeFieldsBatch,
  onSlotsExpanded,
  onBatchUploaded,
  onUploadDeleted,
  onConfirmSubmit,
  onDemoAddPhotos,
  onDemoDuplicateSlot,
  onDemoDeleteSlot,
}: UnlimitedPairWizardProps) {
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const pricingTable = useMemo(() => buildPairPricingTable(20, product), [product]);

  const [step, setStep] = useState<WizardStep>(1);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [showPricingSheet, setShowPricingSheet] = useState<boolean>(false);
  const [expandingSlots, setExpandingSlots] = useState<boolean>(false);
  const [duplicating, setDuplicating] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [failedUploads, setFailedUploads] = useState<FailedUploadItem[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);

  // Guard modals (never silently increase price or silently delete photos!)
  const [pendingOverSelect, setPendingOverSelect] = useState<PendingOverSelect | null>(null);
  const [pendingReduceSlots, setPendingReduceSlots] = useState<ProductSlot[] | null>(null);
  const [reducingConfirmBusy, setReducingConfirmBusy] = useState<boolean>(false);

  // Interactive P2 Crop Modal state
  const [cropSlot, setCropSlot] = useState<ProductSlot | null>(null);
  const [deletingCropSlot, setDeletingCropSlot] = useState<boolean>(false);

  // Track online/offline status cleanly
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const sortedSlots = useMemo(
    () => [...slots].sort((a, b) => a.sort_order - b.sort_order),
    [slots],
  );

  const highestUploadedIndex = useMemo(() => {
    let maxIdx = 0;
    for (const s of sortedSlots) {
      if (uploadsBySlotId.has(s.id)) {
        maxIdx = Math.max(maxIdx, s.sort_order + 1);
      }
    }
    return maxIdx;
  }, [sortedSlots, uploadsBySlotId]);

  const savedInitialCount = useMemo(
    () => parseInitialFrameCount(fieldValues),
    [fieldValues],
  );

  const [visibleCount, setVisibleCount] = useState<number>(() =>
    Math.max(savedInitialCount, Math.max(2, Math.ceil(highestUploadedIndex / 2) * 2)),
  );

  useEffect(() => {
    const minNeeded = Math.max(2, Math.ceil(highestUploadedIndex / 2) * 2);
    setVisibleCount(Math.max(savedInitialCount, minNeeded));
  }, [savedInitialCount, highestUploadedIndex]);

  const displayedSlots = useMemo(() => {
    if (readOnly) {
      const uploadedOnly = sortedSlots.filter((s) => uploadsBySlotId.has(s.id));
      return uploadedOnly.length > 0 ? uploadedOnly : sortedSlots.slice(0, 2);
    }
    return sortedSlots.slice(0, Math.min(visibleCount, sortedSlots.length));
  }, [readOnly, sortedSlots, uploadsBySlotId, visibleCount]);

  const uploadedInVisible = useMemo(
    () => displayedSlots.filter((s) => uploadsBySlotId.has(s.id)),
    [displayedSlots, uploadsBySlotId],
  );
  const emptyInVisible = useMemo(
    () => displayedSlots.filter((s) => !uploadsBySlotId.has(s.id)),
    [displayedSlots, uploadsBySlotId],
  );

  const frameCountForPricing = Math.max(visibleCount, uploads.length);
  const summary = useMemo(
    () => calculateFrame4x6Summary(frameCountForPricing, product),
    [frameCountForPricing, product],
  );
  const grandTotalWithShipping = summary.promoPrice + DEFAULT_SHIPPING_FEE_THB;

  const ensureCapacity = async (targetCount: number): Promise<ProductSlot[]> => {
    const roundedTarget = Math.max(2, Math.ceil(targetCount / 2) * 2);
    if (roundedTarget <= sortedSlots.length) {
      setVisibleCount(roundedTarget);
      onChangeField('initial_frame_count', String(roundedTarget));
      return sortedSlots;
    }

    setExpandingSlots(true);
    setActionError(null);
    try {
      const { slots: updatedSlots } = await ensureOrderSlots(orderCode, token, roundedTarget);
      onSlotsExpanded(updatedSlots);
      setVisibleCount(roundedTarget);
      onChangeField('initial_frame_count', String(roundedTarget));
      return [...updatedSlots].sort((a, b) => a.sort_order - b.sort_order);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถเพิ่มจำนวนกรอบได้ กรุณาลองใหม่');
      return sortedSlots;
    } finally {
      setExpandingSlots(false);
    }
  };

  // Upload a list of files into target empty slots with partial-failure resilience
  const uploadFilesIntoSlots = async (files: File[], targetSlots: ProductSlot[]) => {
    if (files.length === 0 || targetSlots.length === 0) return;
    setActionError(null);
    const succeeded: OrderUpload[] = [];
    const failed: FailedUploadItem[] = [];

    for (let i = 0; i < files.length && i < targetSlots.length; i++) {
      const file = files[i];
      const slot = targetSlots[i];
      setBatchProgress({ current: i + 1, total: Math.min(files.length, targetSlots.length) });

      try {
        const processed = await processImageForUpload(file);
        const presigned = await requestUploadPresignedUrls(orderCode, token, {
          slotId: slot.id,
          mimeType: processed.originalMimeType,
          fileSizeBytes: processed.originalBlob.size,
          thumbMimeType: processed.thumbMimeType,
          thumbSizeBytes: processed.thumbBlob.size,
        });

        await Promise.all([
          uploadBlobToPresignedUrl(
            presigned.originalUploadUrl,
            processed.originalBlob,
            processed.originalMimeType,
          ),
          uploadBlobToPresignedUrl(
            presigned.thumbUploadUrl,
            processed.thumbBlob,
            processed.thumbMimeType,
          ),
        ]);

        const { upload } = await confirmSlotUpload(orderCode, token, {
          slotId: slot.id,
          originalKey: presigned.originalKey,
          thumbKey: presigned.thumbKey,
          originalFilename: processed.originalFilename,
          fileHash: processed.fileHash,
          mimeType: processed.originalMimeType,
          width: processed.width,
          height: processed.height,
        });

        succeeded.push(upload);
      } catch (err) {
        failed.push({
          id: `${slot.id}_${Date.now()}_${i}`,
          file,
          targetSlotId: slot.id,
          error: err instanceof Error ? err.message : 'อัปโหลดไม่สำเร็จ',
        });
      }
    }

    setBatchProgress(null);
    if (succeeded.length > 0) {
      onBatchUploaded(succeeded);
    }
    if (failed.length > 0) {
      setFailedUploads((prev) => [...prev, ...failed]);
    }
  };

  const handleFilesChosen = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || readOnly) return;
    const files = Array.from(fileList);
    if (multiInputRef.current) multiInputRef.current.value = '';

    // Rule from Audit Section 3: NEVER silently auto-increase frame count & price!
    if (files.length > emptyInVisible.length) {
      const totalIfAllAdded = uploadedInVisible.length + files.length;
      const neededEvenFrames = Math.max(visibleCount + 2, Math.ceil(totalIfAllAdded / 2) * 2);
      setPendingOverSelect({
        files,
        remainingEmpty: emptyInVisible.length,
        neededEvenFrames,
        currentFrames: visibleCount,
      });
      return;
    }

    await uploadFilesIntoSlots(files, emptyInVisible);
  };

  const handleAcceptOverSelectExpand = async () => {
    if (!pendingOverSelect) return;
    const { files, neededEvenFrames } = pendingOverSelect;
    setPendingOverSelect(null);
    const updatedSlots = await ensureCapacity(neededEvenFrames);
    const targetEmpties = updatedSlots
      .slice(0, neededEvenFrames)
      .filter((s) => !uploadsBySlotId.has(s.id));
    await uploadFilesIntoSlots(files, targetEmpties);
  };

  const handleAcceptOverSelectKeepCurrent = async () => {
    if (!pendingOverSelect) return;
    const { files, remainingEmpty } = pendingOverSelect;
    setPendingOverSelect(null);
    if (remainingEmpty <= 0) return;
    await uploadFilesIntoSlots(files.slice(0, remainingEmpty), emptyInVisible);
  };

  const handleRetryFailedUploads = async () => {
    if (failedUploads.length === 0) return;
    const toRetry = [...failedUploads];
    setFailedUploads([]);
    const files: File[] = [];
    const targetSlots: ProductSlot[] = [];
    for (const item of toRetry) {
      const slot = sortedSlots.find((s) => s.id === item.targetSlotId);
      if (slot && !uploadsBySlotId.has(slot.id)) {
        files.push(item.file);
        targetSlots.push(slot);
      }
    }
    await uploadFilesIntoSlots(files, targetSlots);
  };

  const handleTriggerPicker = (suggestedDemoCount = 2) => {
    if (readOnly || batchProgress) return;
    setActionError(null);
    if (onDemoAddPhotos) {
      onDemoAddPhotos(suggestedDemoCount);
      return;
    }
    multiInputRef.current?.click();
  };

  // Increase +2 frames (1 pair)
  const handleIncreasePair = async (openPickerAfter = false) => {
    if (readOnly || expandingSlots) return;
    await ensureCapacity(visibleCount + 2);
    if (openPickerAfter) {
      if (onDemoAddPhotos) {
        onDemoAddPhotos(2);
      } else {
        multiInputRef.current?.click();
      }
    }
  };

  // Decrease -2 frames (with confirmation if those 2 frames already contain photos!)
  const handleRequestDecreasePair = () => {
    if (readOnly || visibleCount <= 2) return;
    const nextCount = visibleCount - 2;
    const overflowSlotsWithPhotos = displayedSlots
      .slice(nextCount)
      .filter((s) => uploadsBySlotId.has(s.id));

    if (overflowSlotsWithPhotos.length > 0) {
      setPendingReduceSlots(overflowSlotsWithPhotos);
      return;
    }
    setVisibleCount(nextCount);
    onChangeField('initial_frame_count', String(nextCount));
  };

  const handleConfirmReduceWithDelete = async () => {
    if (!pendingReduceSlots) return;
    setReducingConfirmBusy(true);
    setActionError(null);
    try {
      for (const s of pendingReduceSlots) {
        if (onDemoDeleteSlot) {
          onDemoDeleteSlot(s.id);
        } else {
          await deleteSlotUpload(orderCode, token, s.id);
          onUploadDeleted(s.id);
        }
      }
      const nextCount = Math.max(2, visibleCount - 2);
      setVisibleCount(nextCount);
      onChangeField('initial_frame_count', String(nextCount));
      setPendingReduceSlots(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถลบรูปส่วนเกินได้');
    } finally {
      setReducingConfirmBusy(false);
    }
  };

  // A3: "ใช้รูปนี้ซ้ำทั้ง 2 กรอบ" (instant duplicate into remaining empty slot)
  const handleDuplicateLastPhoto = async () => {
    if (readOnly || duplicating || emptyInVisible.length === 0 || uploadedInVisible.length === 0) {
      return;
    }
    const sourceSlot = uploadedInVisible[uploadedInVisible.length - 1];
    const targetSlot = emptyInVisible[0];

    if (onDemoDuplicateSlot) {
      onDemoDuplicateSlot(sourceSlot.id, targetSlot.id);
      return;
    }

    setDuplicating(true);
    setActionError(null);
    try {
      const { upload } = await duplicateOrderSlot(orderCode, token, sourceSlot.id, targetSlot.id);
      onBatchUploaded([upload]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'ไม่สามารถใช้รูปซ้ำได้ กรุณาลองใหม่');
    } finally {
      setDuplicating(false);
    }
  };

  const handleFrameTap = (slot: ProductSlot) => {
    if (swapSourceSlotId) {
      onSwapWithTarget(slot);
      return;
    }
    const existingUpload = uploadsBySlotId.get(slot.id);
    if (existingUpload && !readOnly) {
      setCropSlot(slot);
      return;
    }
    onSelectEmptySlot(slot);
  };

  const handleQuickFlipOrientation = (slot: ProductSlot, currentOrientation: FrameOrientation) => {
    const next: FrameOrientation = currentOrientation === 'landscape' ? 'portrait' : 'landscape';
    onChangeField(`orient_${slot.slot_key}`, next);
  };

  const handleSaveCropTransform = (slot: ProductSlot, next: FrameTransform) => {
    onChangeFieldsBatch({
      [`orient_${slot.slot_key}`]: next.orientation,
      [`crop_${slot.slot_key}`]: serializeFrameCrop({
        zoom: next.zoom,
        panX: next.panX,
        panY: next.panY,
      }),
    });
  };

  const goToStep = (nextStep: WizardStep) => {
    setStep(nextStep);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const remainingEmptyCount = emptyInVisible.length;
  const allFramesFilled = remainingEmptyCount === 0 && uploadedInVisible.length >= 2;
  const canSubmit = !readOnly && !submitting && uploadedInVisible.length > 0;

  // Read-only view (after submission)
  if (readOnly) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#EDE7E0] bg-white p-4 sm:p-5 shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDE7E0] pb-3">
            <div>
              <h2 className="text-base font-bold text-[#44352D]">
                กรอบขาว 4×6 นิ้ว · {uploadedInVisible.length} กรอบ ({summary.billablePairs} คู่)
              </h2>
              <p className="text-xs text-[#7B685E]">รับรูปภาพครบถ้วนและส่งให้ทีมผลิตแล้วค่ะ</p>
            </div>
            <span className="rounded-full bg-[#E8F3EC] px-3 py-1 text-sm font-bold text-[#52866A] tabular-nums">
              ยอดกรอบ ฿{formatBaht(summary.promoPrice)}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {displayedSlots.map((slot) => {
              const upload = uploadsBySlotId.get(slot.id);
              const transform = resolveFrameTransform(slot.slot_key, fieldValues, upload);
              const isLandscape = transform.orientation === 'landscape';
              return (
                <div
                  key={slot.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#EDE7E0] bg-[#FAF8F5] p-2.5"
                >
                  <div className="flex min-h-[160px] items-center justify-center">
                    <div
                      className={`rounded-lg bg-white p-2 shadow-sm ring-1 ring-[#E6DDD1] ${
                        isLandscape ? 'w-full' : 'w-[80%]'
                      }`}
                    >
                      <div
                        className={`relative w-full overflow-hidden rounded-[3px] bg-[#F2EDE6] ${
                          isLandscape ? 'aspect-[3/2]' : 'aspect-[2/3]'
                        }`}
                      >
                        {upload?.thumb_url && (
                          <img
                            src={upload.thumb_url}
                            alt={slot.label_display}
                            style={getFrameImageStyle(transform)}
                            className="h-full w-full"
                          />
                        )}
                      </div>
                    </div>
                  </div>
                  <p className="mt-2 text-center text-xs font-semibold text-[#44352D]">
                    {slot.label_display} · {isLandscape ? 'แนวนอน' : 'แนวตั้ง'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Mobile Sticky Bottom Action Bar config (per Audit Section 4)
  const mobileBarConfig = (() => {
    if (step === 1) {
      if (remainingEmptyCount > 0) {
        return {
          statusTop: `เหลืออีก ${remainingEmptyCount} กรอบ`,
          statusSub: `ใส่รูปแล้ว ${uploadedInVisible.length} จาก ${visibleCount} กรอบ`,
          ctaLabel: 'เลือกรูปเพิ่ม',
          disabled: Boolean(batchProgress) || expandingSlots,
          onClick: () => handleTriggerPicker(remainingEmptyCount),
        };
      }
      return {
        statusTop: `ครบ ${visibleCount} กรอบแล้ว`,
        statusSub: `ค่ากรอบ ฿${formatBaht(summary.promoPrice)}`,
        ctaLabel: 'กรอกที่อยู่',
        disabled: false,
        onClick: () => goToStep(2),
      };
    }
    if (step === 2) {
      return {
        statusTop: `ยอดรวมโดยประมาณ ฿${formatBaht(grandTotalWithShipping)}`,
        statusSub: `${visibleCount} กรอบ + ค่าส่งเริ่มต้น ฿${DEFAULT_SHIPPING_FEE_THB}`,
        ctaLabel: 'ตรวจสอบคำสั่งซื้อ',
        disabled: false,
        onClick: () => goToStep(3),
      };
    }
    return {
      statusTop: `ยอดรวม ฿${formatBaht(grandTotalWithShipping)}`,
      statusSub: `ใส่รูปแล้ว ${uploadedInVisible.length} จาก ${visibleCount} กรอบ`,
      ctaLabel: submitting ? 'กำลังส่ง...' : 'ยืนยันส่งรูปภาพ',
      disabled: !canSubmit,
      onClick: () => onConfirmSubmit(remainingEmptyCount > 0),
    };
  })();

  return (
    <div className="space-y-4 pb-24 md:pb-8">
      {/* Hidden Multi-Photo Input */}
      <input
        ref={multiInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
        className="hidden"
        onChange={(e) => void handleFilesChosen(e.target.files)}
      />

      {/* ===================================================================
          TOP 3-STEP PROGRESS BAR + SINGLE UNIFIED SAVE/OFFLINE STATUS
         =================================================================== */}
      <div className="rounded-2xl border border-[#EDE7E0] bg-white p-3.5 sm:p-4 shadow-soft">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#7B685E]">
            ขั้นที่ {step} จาก 3
          </span>

          {/* Single Unified Save / Network Status Pill */}
          {!isOnline ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
              <CloudOff className="h-3.5 w-3.5" />
              รอเชื่อมต่ออินเทอร์เน็ต
            </span>
          ) : saveState === 'saving' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F5] px-3 py-1 text-xs font-medium text-[#7B685E]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B65336]" />
              กำลังบันทึก…
            </span>
          ) : saveState === 'saved' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F3EC] px-3 py-1 text-xs font-semibold text-[#52866A]">
              <Check className="h-3.5 w-3.5" />
              บันทึกแล้ว
            </span>
          ) : saveState === 'error' ? (
            <button
              type="button"
              onClick={onRetrySave}
              className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              บันทึกไม่สำเร็จ · แตะลองใหม่
            </button>
          ) : null}
        </div>

        <nav aria-label="ขั้นตอนการส่งรูปภาพ" className="grid grid-cols-3 gap-2">
          {[
            { num: 1 as WizardStep, label: 'เลือกรูปภาพ' },
            { num: 2 as WizardStep, label: 'ที่อยู่จัดส่ง' },
            { num: 3 as WizardStep, label: 'ตรวจสอบและยืนยัน' },
          ].map((item) => {
            const isCurrent = step === item.num;
            const isDone =
              (item.num === 1 && allFramesFilled && step > 1) ||
              (item.num === 2 && step > 2);

            return (
              <button
                key={item.num}
                type="button"
                onClick={() => goToStep(item.num)}
                aria-current={isCurrent ? 'step' : undefined}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs sm:text-sm font-semibold transition-all ${
                  isCurrent
                    ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                    : isDone
                      ? 'border-[#C5E9D6] bg-[#E5F6ED]/65 text-[#146145]'
                      : 'border-[#EAE8E5] bg-white text-[#78726D] hover:bg-[#FAF9F7]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    isCurrent
                      ? 'bg-[#C65137] text-white'
                      : isDone
                        ? 'bg-[#146145] text-white'
                        : 'bg-[#F0EDE8] text-[#78726D]'
                  }`}
                >
                  {isDone ? <Check className="h-3 w-3" /> : item.num}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* ===================================================================
          STEP 1 — เลือกรูปภาพ
         =================================================================== */}
      {step === 1 && (
        <div className="space-y-4">
          {/* Hero Action Card */}
          <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg sm:text-xl font-bold text-[#302D2B]">
                    {product?.name || 'กรอบขาว 4×6 นิ้ว'} · {visibleCount} กรอบ{' '}
                    <span className="text-[#C65137] tabular-nums">
                      ฿{formatBaht(summary.promoPrice)}
                    </span>
                  </h1>
                  {summary.savings > 0 && (
                    <span className="rounded-full bg-[#E8F3EC] px-2.5 py-0.5 text-xs font-bold text-[#52866A]">
                      ประหยัด ฿{formatBaht(summary.savings)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm font-medium text-[#7B685E]">
                  ใส่รูปแล้ว{' '}
                  <strong className="text-[#44352D]">
                    {uploadedInVisible.length} จาก {visibleCount} กรอบ
                  </strong>{' '}
                  · กรอบสีขาวมินิมอล รวมพิมพ์ภาพแล้ว
                </p>
              </div>
            </div>

            {/* Primary CTA: เลือกรูปจากเครื่อง (Distinct Botanical Emerald Green #1E7E52 so it stands out immediately) */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={() => handleTriggerPicker(Math.max(1, remainingEmptyCount || 2))}
                className="flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#1E7E52] px-5 py-3.5 text-base sm:text-lg font-bold text-white shadow-[0_8px_22px_rgba(30,126,82,0.34)] ring-2 ring-[#1E7E52]/15 transition-all duration-200 hover:bg-[#176441] active:scale-[0.98] disabled:opacity-60"
              >
                {batchProgress ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    กำลังอัปโหลดรูปที่ {batchProgress.current}/{batchProgress.total}...
                  </>
                ) : (
                  <>
                    <Images className="h-6 w-6" />
                    <span>เลือกรูปจากเครื่อง</span>
                  </>
                )}
              </button>

              {/* Privacy Reassurance right near upload button */}
              <p className="flex items-center justify-center gap-1.5 text-center text-xs text-[#7B685E]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#52866A]" />
                <span>รูปภาพของคุณจะใช้สำหรับจัดทำสินค้าตามออเดอร์นี้เท่านั้น</span>
              </p>
            </div>

            {/* Symmetrical Balanced Frame Count Stepper (48px mobile targets!) */}
            <div className="grid grid-cols-3 items-center gap-2 rounded-2xl border border-[#EDE7E0] bg-[#FAF8F5] p-1.5">
              <button
                type="button"
                disabled={visibleCount <= 2 || expandingSlots}
                onClick={handleRequestDecreasePair}
                aria-label="ลดจำนวนกรอบ 2 กรอบ"
                className="inline-flex min-h-[48px] items-center justify-center gap-1 rounded-xl border border-[#EDE7E0] bg-white px-2 text-xs sm:text-sm font-semibold text-[#44352D] shadow-sm transition hover:bg-[#FAF8F5] active:scale-[0.97] disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
                <span>ลด 2 กรอบ</span>
              </button>

              <div className="text-center">
                <p className="text-sm sm:text-base font-bold text-[#44352D] tabular-nums leading-tight">
                  {visibleCount} กรอบ
                </p>
                <p className="text-xs text-[#7B685E]">{Math.ceil(visibleCount / 2)} คู่</p>
              </div>

              <button
                type="button"
                disabled={expandingSlots}
                onClick={() => void handleIncreasePair(false)}
                aria-label="เพิ่มจำนวนกรอบ 2 กรอบ"
                className="inline-flex min-h-[48px] items-center justify-center gap-1 rounded-xl border border-[#B65336]/40 bg-white px-2 text-xs sm:text-sm font-semibold text-[#B65336] shadow-sm transition hover:bg-[#FDF1ED] active:scale-[0.97] disabled:opacity-50"
              >
                {expandingSlots ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>เพิ่ม 2 กรอบ</span>
              </button>
            </div>

            {/* Single Consolidated Promo Strip + 44px Bottom-Sheet Price Table Trigger */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDE7E0] pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {[
                  { frames: 2, label: '2 กรอบ ฿99' },
                  { frames: 4, label: '4 กรอบ ฿189' },
                  { frames: 6, label: '6 กรอบ ฿269' },
                ].map((tier) => {
                  const active = visibleCount === tier.frames;
                  return (
                    <span
                      key={tier.frames}
                      className={`rounded-full px-2.5 py-1 font-semibold ${
                        active
                          ? 'bg-[#FDF1ED] text-[#B65336] ring-1 ring-[#B65336]/30'
                          : 'bg-[#FAF8F5] text-[#7B685E]'
                      }`}
                    >
                      {tier.label}
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setShowPricingSheet(true)}
                className="inline-flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-[#B65336] transition hover:bg-[#FDF1ED]"
              >
                ดูราคาทั้งหมด
              </button>
            </div>
          </div>

          {/* Partial Upload Failure Recovery Banner */}
          {failedUploads.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs sm:text-sm text-rose-900">
                  <p className="font-bold">
                    อัปโหลดไม่สำเร็จ {failedUploads.length} รูป (รูปอื่นที่สำเร็จถูกเก็บไว้แล้วค่ะ)
                  </p>
                  <ul className="mt-1 list-disc pl-4 text-xs text-rose-800">
                    {failedUploads.map((f) => (
                      <li key={f.id}>
                        {f.file.name}: {f.error}
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setFailedUploads([])}
                  aria-label="ปิดการแจ้งเตือน"
                  className="p-1 text-rose-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <button
                type="button"
                disabled={Boolean(batchProgress)}
                onClick={() => void handleRetryFailedUploads()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-rose-700"
              >
                <RefreshCw className="h-4 w-4" />
                ลองอัปโหลดรูปที่ล้มเหลวใหม่
              </button>
            </div>
          )}

          {actionError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-rose-800">
              {actionError}
            </div>
          )}

          {/* Clean 2-Column White 4x6 Frame Grid */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {displayedSlots.map((slot) => {
              const upload = uploadsBySlotId.get(slot.id);
              const transform = resolveFrameTransform(slot.slot_key, fieldValues, upload);
              const isLandscape = transform.orientation === 'landscape';
              const cropEdited = isCropModified(transform);
              const isDup = Boolean(upload && duplicateHashes.has(upload.file_hash));
              const isLowRes = Boolean(
                upload &&
                  ((upload.width && upload.width < LOW_RES_THRESHOLD_PX) ||
                    (upload.height && upload.height < LOW_RES_THRESHOLD_PX)),
              );
              const isSwapSource = swapSourceSlotId === slot.id;
              const isSwapTarget = Boolean(swapSourceSlotId && swapSourceSlotId !== slot.id);

              return (
                <div
                  key={slot.id}
                  className="flex flex-col rounded-2xl border border-[#EDE7E0] bg-[#FAF8F5] p-2.5 sm:p-3"
                >
                  <div className="flex min-h-[210px] sm:min-h-[250px] items-center justify-center">
                    <button
                      type="button"
                      onClick={() => handleFrameTap(slot)}
                      aria-label={
                        upload
                          ? `จัดภาพหรือเปลี่ยนรูป${slot.label_display}`
                          : `เลือกรูปสำหรับ${slot.label_display}`
                      }
                      className={`group relative overflow-hidden rounded-lg bg-white p-2 sm:p-2.5 shadow-[0_8px_22px_rgba(68,53,45,0.1)] ring-1 transition-all duration-200 active:scale-[0.98] ${
                        isLandscape ? 'w-full' : 'w-[80%] sm:w-[76%]'
                      } ${
                        isSwapSource
                          ? 'ring-2 ring-[#B65336]'
                          : isSwapTarget
                            ? 'ring-2 ring-dashed ring-[#B65336]'
                            : upload
                              ? 'ring-[#E6DDD1] hover:-translate-y-0.5'
                              : 'ring-dashed ring-[#D6CBC0] hover:ring-[#B65336]'
                      }`}
                    >
                      <div
                        className={`relative w-full overflow-hidden rounded-[4px] bg-[#FAF8F5] transition-all duration-200 ${
                          isLandscape ? 'aspect-[3/2]' : 'aspect-[2/3]'
                        }`}
                      >
                        {upload?.thumb_url ? (
                          <img
                            src={upload.thumb_url}
                            alt={slot.label_display}
                            style={getFrameImageStyle(transform)}
                            className="h-full w-full"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-2 text-center">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#B65336] text-white shadow-sm transition group-hover:scale-105">
                              <ImagePlus className="h-5 w-5" />
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-[#44352D]">
                              {slot.label_display}
                            </span>
                          </div>
                        )}

                        <span className="absolute left-1.5 top-1.5 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-[#44352D] shadow-sm">
                          #{slot.sort_order + 1}
                        </span>

                        {upload && (
                          <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                            <SlidersHorizontal className="h-2.5 w-2.5" />
                            {cropEdited ? 'จัดภาพแล้ว' : 'จัดภาพ'}
                          </span>
                        )}

                        {(isDup || isLowRes) && (
                          <span
                            title={
                              isDup
                                ? 'รูปนี้ใช้ซ้ำกับกรอบอื่น'
                                : 'ความละเอียดภาพค่อนข้างต่ำ แนะนำใช้ภาพต้นฉบับ'
                            }
                            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-sm"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                          </span>
                        )}

                        {isSwapTarget && (
                          <span className="absolute inset-0 flex items-center justify-center bg-[#B65336]/20">
                            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-[#B65336] shadow">
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                              สลับมาที่นี่
                            </span>
                          </span>
                        )}
                      </div>
                    </button>
                  </div>

                  {/* 44px Accessible 1-Tap Orientation Flip Button */}
                  <button
                    type="button"
                    onClick={() => handleQuickFlipOrientation(slot, transform.orientation)}
                    aria-label={`สลับแนว${slot.label_display} (ปัจจุบัน${isLandscape ? 'แนวนอน' : 'แนวตั้ง'})`}
                    className="mt-2.5 flex min-h-[44px] w-full items-center justify-between gap-1.5 rounded-xl border border-[#EDE7E0] bg-white px-3 py-2 text-xs font-semibold text-[#44352D] shadow-sm transition hover:border-[#B65336]/50 hover:bg-[#FDF1ED]/60 active:scale-[0.97]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {isLandscape ? (
                        <>
                          <RectangleHorizontal className="h-4 w-4 text-[#B65336]" />
                          <span>แนวนอน</span>
                        </>
                      ) : (
                        <>
                          <RectangleVertical className="h-4 w-4 text-[#B65336]" />
                          <span>แนวตั้ง</span>
                        </>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[11px] font-semibold text-[#7B685E]">
                      <RotateCw className="h-3 w-3" />
                      สลับ
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* A3: 1 Empty Frame Left -> Let Customer Choose "ใช้รูปนี้ซ้ำทั้ง 2 กรอบ" OR "เลือกรูปเพิ่ม"! */}
          {uploadedInVisible.length > 0 && remainingEmptyCount === 1 && (
            <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/85 p-4 space-y-3 animate-yimory-pop">
              <div>
                <p className="text-sm sm:text-base font-bold text-amber-950">
                  เหลืออีก 1 กรอบ (ใส่รูปแล้ว {uploadedInVisible.length} จาก {visibleCount} กรอบ)
                </p>
                <p className="mt-0.5 text-xs sm:text-sm text-amber-900/80">
                  เลือกรูปเพิ่มอีก 1 รูป หรือจะใช้รูปล่าสุดซ้ำอีกกรอบก็ได้ค่ะ
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={Boolean(batchProgress)}
                  onClick={() => handleTriggerPicker(1)}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#1E7E52] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#176441] active:scale-[0.98]"
                >
                  <Plus className="h-4 w-4" />
                  เลือกรูปที่ {emptyInVisible[0].sort_order + 1} เพิ่ม
                </button>
                <button
                  type="button"
                  disabled={duplicating}
                  onClick={() => void handleDuplicateLastPhoto()}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-amber-400 bg-white px-4 py-2.5 text-sm font-bold text-amber-950 transition hover:bg-amber-100 active:scale-[0.98]"
                >
                  {duplicating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {visibleCount === 2 ? 'ใช้รูปนี้ทั้ง 2 กรอบ' : 'ใช้รูปล่าสุดซ้ำในกรอบนี้'}
                </button>
              </div>
            </div>
          )}

          {/* PLUS SALE UPSELL CARDS (Clean, warm, appears when all current frames are filled!) */}
          {allFramesFilled && visibleCount === 2 && (
            <div className="rounded-2xl border-2 border-[#B65336]/45 bg-gradient-to-br from-[#FDF1ED] via-white to-[#FAF8F5] p-4 sm:p-5 shadow-soft space-y-3 animate-yimory-pop">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#B65336] px-3 py-0.5 text-xs font-bold text-white">
                  <Star className="h-3.5 w-3.5 fill-current" />
                  แพ็กเกจแนะนำ · เพิ่มเพียง +฿90
                </span>
                <p className="mt-2 text-base sm:text-lg font-bold text-[#44352D]">
                  ครบ 2 กรอบแล้ว! เพิ่มอีก 2 กรอบเป็น 4 กรอบ เพียง ฿189
                </p>
                <p className="text-xs sm:text-sm text-[#7B685E]">
                  จากปกติ <span className="line-through">฿198</span> · ประหยัดทันที{' '}
                  <strong className="text-[#52866A]">฿9</strong> (เฉลี่ยกรอบละ 47.25.-)
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={() => void handleIncreasePair(true)}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#B65336] bg-white px-4 py-3 text-sm sm:text-base font-bold text-[#B65336] transition hover:bg-[#FDF1ED] active:scale-[0.98]"
              >
                <Plus className="h-5 w-5" />
                เพิ่มเป็น 4 กรอบ (+฿90)
              </button>
            </div>
          )}

          {allFramesFilled && visibleCount === 4 && (
            <div className="rounded-2xl border-2 border-[#52866A]/55 bg-gradient-to-br from-[#E8F3EC]/80 via-white to-[#FDF1ED]/70 p-4 sm:p-5 shadow-soft space-y-3 animate-yimory-pop">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#52866A] px-3 py-0.5 text-xs font-bold text-white">
                  <Flame className="h-3.5 w-3.5" />
                  คู่ที่ 3 ลดแรงสุด! เพิ่มแค่ +฿80
                </span>
                <p className="mt-2 text-base sm:text-lg font-bold text-[#44352D]">
                  เพิ่มอีก 2 กรอบเป็น 6 กรอบ เพียง ฿269 (ประหยัดรวม ฿28)
                </p>
                <p className="text-xs sm:text-sm text-[#7B685E]">
                  แพ็กเกจครอบครัว · คู่เพิ่มตกกรอบละ 40 บาทเท่านั้นค่ะ 🌷
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={() => void handleIncreasePair(true)}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#52866A] bg-white px-4 py-3 text-sm sm:text-base font-bold text-[#52866A] transition hover:bg-[#E8F3EC] active:scale-[0.98]"
              >
                <Plus className="h-5 w-5" />
                เพิ่มเป็น 6 กรอบ (+฿80)
              </button>
            </div>
          )}

          {allFramesFilled && visibleCount >= 6 && (
            <div className="flex flex-col gap-3 rounded-2xl border border-[#52866A]/40 bg-[#E8F3EC]/50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-[#355E48]">
                  🎉 ได้เรทสุดคุ้ม +฿80/คู่แล้ว (ประหยัดรวม ฿{formatBaht(summary.savings)})
                </p>
                <p className="text-xs text-[#7B685E]">
                  ต้องการเพิ่มอีก 2 กรอบเป็น {summary.nextFrames} กรอบ เพียง ฿{formatBaht(summary.nextPromoPrice)}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={() => void handleIncreasePair(true)}
                className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#52866A] bg-white px-4 py-2 text-sm font-bold text-[#52866A] transition hover:bg-[#E8F3EC]"
              >
                <Plus className="h-4 w-4" />
                เพิ่มอีก 2 กรอบ (+฿80)
              </button>
            </div>
          )}

          {/* Desktop Step 1 -> Step 2 Footer Button */}
          <div className="hidden md:flex items-center justify-end pt-2">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-[#44352D] px-7 py-3 text-base font-bold text-white shadow-sm transition hover:bg-[#2F241E] active:scale-[0.98]"
            >
              <span>ถัดไป: กรอกที่อยู่จัดส่ง</span>
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================
          STEP 2 — ที่อยู่จัดส่ง & รายละเอียดเพิ่มเติม (ไม่บังคับตาม A2)
         =================================================================== */}
      {step === 2 && (
          <div className="rounded-2xl border border-[#EAE8E5] bg-white p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-start gap-3 border-b border-[#EAE8E5] pb-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDF6F4] text-[#C65137]">
                <MapPin className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-[#302D2B]">ที่อยู่จัดส่ง</h2>
                <p className="mt-0.5 text-sm text-[#78726D]">
                  หากแจ้งที่อยู่กับแอดมินทางแชทแล้ว สามารถข้ามไปขั้นตรวจสอบคำสั่งซื้อได้เลยค่ะ
                </p>
              </div>
            </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="field-shipping_name"
                className="mb-1.5 block text-sm sm:text-base font-semibold text-[#44352D]"
              >
                ชื่อ-นามสกุลผู้รับ
              </label>
              <input
                id="field-shipping_name"
                type="text"
                autoComplete="name"
                maxLength={100}
                value={fieldValues.shipping_name ?? ''}
                onChange={(e) => onChangeField('shipping_name', e.target.value)}
                placeholder="เช่น คุณสมหญิง ใจดี"
                className="input-minimal min-h-[50px] text-base"
              />
            </div>

            <div>
              <label
                htmlFor="field-shipping_phone"
                className="mb-1.5 block text-sm sm:text-base font-semibold text-[#44352D]"
              >
                เบอร์โทรศัพท์
              </label>
              <input
                id="field-shipping_phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                maxLength={30}
                value={fieldValues.shipping_phone ?? ''}
                onChange={(e) => onChangeField('shipping_phone', e.target.value)}
                placeholder="เช่น 081-234-5678"
                className="input-minimal min-h-[50px] text-base"
              />
            </div>

            <div>
              <label
                htmlFor="field-shipping_address"
                className="mb-1.5 block text-sm sm:text-base font-semibold text-[#44352D]"
              >
                ที่อยู่จัดส่ง
              </label>
              <textarea
                id="field-shipping_address"
                rows={4}
                autoComplete="street-address"
                maxLength={500}
                value={fieldValues.shipping_address ?? ''}
                onChange={(e) => onChangeField('shipping_address', e.target.value)}
                placeholder="บ้านเลขที่ / ถนน / แขวง-ตำบล / เขต-อำเภอ / จังหวัด / รหัสไปรษณีย์ (วางที่อยู่จากแชทได้เลย)"
                className="input-minimal resize-y text-base leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="field-customer_note"
                className="mb-1.5 block text-sm sm:text-base font-semibold text-[#44352D]"
              >
                รายละเอียดเพิ่มเติม / หมายเหตุถึงร้าน{' '}
                <span className="font-normal text-[#7B685E]">(ไม่บังคับ)</span>
              </label>
              <textarea
                id="field-customer_note"
                rows={3}
                maxLength={500}
                value={fieldValues.customer_note ?? ''}
                onChange={(e) => onChangeField('customer_note', e.target.value)}
                placeholder="เช่น ต้องการให้จัดส่งภายในวันที่..., หรือฝากข้อความเพิ่มเติมถึงทีมงาน"
                className="input-minimal resize-none text-base"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2.5 border-t border-[#EDE7E0] pt-4 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={() => goToStep(1)}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#EDE7E0] bg-white px-5 py-3 text-sm font-semibold text-[#44352D] transition hover:bg-[#FAF8F5]"
            >
              <ArrowLeft className="h-4 w-4" />
              ย้อนกลับไปแก้ไขรูป
            </button>

            <button
              type="button"
              onClick={() => goToStep(3)}
              className="hidden md:inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl bg-[#C65137] px-7 py-3 text-base font-bold text-white shadow-sm transition hover:bg-[#AE422A]"
            >
              <span>ตรวจสอบคำสั่งซื้อ</span>
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================
          STEP 3 — ตรวจสอบและยืนยัน (Review Photos + Address + Itemized Total)
         =================================================================== */}
      {step === 3 && (
        <div className="space-y-4">
          {/* Review Section 1: Photos & Framing */}
          <div className="rounded-2xl border border-[#EDE7E0] bg-white p-4 sm:p-5 shadow-soft space-y-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#EDE7E0] pb-3">
              <div>
                <h2 className="text-base font-bold text-[#44352D]">
                  1. รูปภาพที่จะจัดทำ ({uploadedInVisible.length} จาก {visibleCount} กรอบ)
                </h2>
                <p className="text-xs text-[#7B685E]">
                  ตรวจสอบแนวตั้ง/แนวนอนและตำแหน่งภาพก่อนส่งผลิตค่ะ
                </p>
              </div>
              <button
                type="button"
                onClick={() => goToStep(1)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-3 text-sm font-semibold text-[#B65336] hover:bg-[#FDF1ED]"
              >
                <Pencil className="h-3.5 w-3.5" />
                แก้ไข
              </button>
            </div>

            {uploadedInVisible.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/70 p-5 text-center space-y-2.5">
                <p className="text-sm font-bold text-amber-950">
                  ยังไม่ได้อัปโหลดรูปภาพเลยค่ะ
                </p>
                <button
                  type="button"
                  onClick={() => goToStep(1)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B65336] px-4 py-2 text-sm font-bold text-white"
                >
                  <ImagePlus className="h-4 w-4" />
                  กลับไปเลือกรูปภาพ
                </button>
              </div>
            ) : (
              <>
                {remainingEmptyCount > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <span>
                      ยังขาดอีก <strong>{remainingEmptyCount} กรอบ</strong> (ใส่แล้ว{' '}
                      {uploadedInVisible.length} จาก {visibleCount} กรอบ)
                    </span>
                    <button
                      type="button"
                      onClick={() => goToStep(1)}
                      className="font-bold text-[#B65336] underline underline-offset-2"
                    >
                      กลับไปใส่รูปเพิ่ม
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {displayedSlots.map((slot) => {
                    const upload = uploadsBySlotId.get(slot.id);
                    const transform = resolveFrameTransform(slot.slot_key, fieldValues, upload);
                    const isLandscape = transform.orientation === 'landscape';

                    return (
                      <div
                        key={slot.id}
                        className="flex flex-col justify-between rounded-xl border border-[#EDE7E0] bg-[#FAF8F5] p-2"
                      >
                        <div className="flex min-h-[145px] items-center justify-center">
                          <div
                            className={`rounded-md bg-white p-1.5 shadow-sm ring-1 ring-[#E6DDD1] ${
                              isLandscape ? 'w-full' : 'w-[78%]'
                            }`}
                          >
                            <div
                              className={`relative w-full overflow-hidden rounded-[3px] bg-[#F2EDE6] ${
                                isLandscape ? 'aspect-[3/2]' : 'aspect-[2/3]'
                              }`}
                            >
                              {upload?.thumb_url ? (
                                <img
                                  src={upload.thumb_url}
                                  alt={slot.label_display}
                                  style={getFrameImageStyle(transform)}
                                  className="h-full w-full"
                                />
                              ) : (
                                <div className="flex h-full items-center justify-center text-[11px] font-medium text-amber-700">
                                  ยังไม่มีรูป
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                        <p className="mt-1.5 text-center text-[11px] font-semibold text-[#44352D]">
                          #{slot.sort_order + 1} · {isLandscape ? 'แนวนอน 6×4' : 'แนวตั้ง 4×6'}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Review Section 2: Shipping Address & Note */}
          <div className="rounded-2xl border border-[#EDE7E0] bg-white p-4 sm:p-5 shadow-soft space-y-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#EDE7E0] pb-2.5">
              <h2 className="text-base font-bold text-[#44352D]">2. ที่อยู่จัดส่ง</h2>
              <button
                type="button"
                onClick={() => goToStep(2)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl px-3 text-sm font-semibold text-[#B65336] hover:bg-[#FDF1ED]"
              >
                <Pencil className="h-3.5 w-3.5" />
                แก้ไข
              </button>
            </div>

            {fieldValues.shipping_name ||
            fieldValues.shipping_phone ||
            fieldValues.shipping_address ? (
              <dl className="divide-y divide-[#EDE7E0]/70 text-sm">
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-[#7B685E]">ผู้รับ</dt>
                  <dd className="text-right font-semibold text-[#44352D]">
                    {fieldValues.shipping_name || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="text-[#7B685E]">เบอร์โทร</dt>
                  <dd className="text-right font-semibold text-[#44352D]">
                    {fieldValues.shipping_phone || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2">
                  <dt className="shrink-0 text-[#7B685E]">ที่อยู่</dt>
                  <dd className="whitespace-pre-wrap text-right font-medium text-[#44352D]">
                    {fieldValues.shipping_address || '-'}
                  </dd>
                </div>
                {fieldValues.customer_note?.trim() && (
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="shrink-0 text-[#7B685E]">หมายเหตุ</dt>
                    <dd className="whitespace-pre-wrap text-right text-[#44352D]">
                      {fieldValues.customer_note.trim()}
                    </dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="rounded-xl bg-[#FAF8F5] px-3.5 py-3 text-sm text-[#7B685E]">
                ยังไม่ได้กรอกที่อยู่จัดส่ง (หากแจ้งแอดมินทางแชทแล้ว สามารถกดยืนยันได้เลยค่ะ)
              </p>
            )}
          </div>

          {/* Review Section 3: Itemized Price Breakdown (P0!) */}
          <div className="rounded-2xl border border-[#EDE7E0] bg-white p-4 sm:p-5 shadow-soft space-y-3">
            <h2 className="text-base font-bold text-[#44352D]">3. สรุปยอดโดยประมาณ</h2>

            <dl className="space-y-2 text-sm tabular-nums">
              <div className="flex items-start justify-between gap-4">
                <dt className="text-[#44352D]">
                  กรอบขาว 4×6 นิ้ว {summary.billableFrames} กรอบ ({summary.billablePairs} คู่) รวมพิมพ์ภาพ
                  {summary.savings > 0 && (
                    <span className="ml-2 inline-block rounded-full bg-[#E8F3EC] px-2 py-0.5 text-[11px] font-bold text-[#52866A]">
                      ประหยัด ฿{formatBaht(summary.savings)}
                    </span>
                  )}
                </dt>
                <dd className="shrink-0 font-bold text-[#44352D]">
                  {summary.savings > 0 && (
                    <span className="mr-1.5 font-normal text-[#9B8A80] line-through">
                      ฿{formatBaht(summary.normalPrice)}
                    </span>
                  )}
                  ฿{formatBaht(summary.promoPrice)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 text-[#7B685E]">
                <dt>ค่าจัดส่ง (เริ่มต้น)</dt>
                <dd className="font-semibold text-[#44352D]">฿{DEFAULT_SHIPPING_FEE_THB}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-[#EDE7E0] pt-3 text-base sm:text-lg font-bold text-[#44352D]">
                <dt>ยอดรวมโดยประมาณ</dt>
                <dd className="text-xl text-[#B65336]">฿{formatBaht(grandTotalWithShipping)}</dd>
              </div>
            </dl>

            <p className="rounded-xl bg-[#FAF8F5] px-3.5 py-2.5 text-xs leading-relaxed text-[#7B685E]">
              หลังยืนยันแล้ว หากต้องการแก้ไข กรุณาทักแอดมินพร้อมเลขออเดอร์{' '}
              <strong className="text-[#44352D]">{orderCode}</strong> ค่ะ
            </p>

            {submitError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-rose-800">
                {submitError}
              </div>
            )}

            {/* Final Submit Button (Real disabled state when empty or submitting!) */}
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => onConfirmSubmit(remainingEmptyCount > 0)}
              className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C65137] px-5 py-3.5 text-base sm:text-lg font-bold text-white shadow-md transition hover:bg-[#AE422A] active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-[#D6CBC0] disabled:text-white/90 disabled:shadow-none"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  กำลังส่งรูปภาพ...
                </>
              ) : (
                <>
                  <Send className="h-5 w-5" />
                  ยืนยันส่งรูปภาพ
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================
          MOBILE STICKY BOTTOM BAR (1 concise status + 1 clear primary CTA)
         =================================================================== */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#EDE7E0] bg-white/95 px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(68,53,45,0.08)] backdrop-blur-md md:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[#44352D] tabular-nums">
              {mobileBarConfig.statusTop}
            </p>
            <p className="truncate text-xs text-[#7B685E] tabular-nums">
              {mobileBarConfig.statusSub}
            </p>
          </div>
          <button
            type="button"
            disabled={mobileBarConfig.disabled}
            onClick={mobileBarConfig.onClick}
            className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-1.5 rounded-2xl bg-[#C65137] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.97] disabled:cursor-not-allowed disabled:bg-[#D6CBC0] disabled:text-white/90"
          >
            <span>{mobileBarConfig.ctaLabel}</span>
            {step < 3 && <ArrowRight className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* ===================================================================
          BOTTOM SHEET: FULL 20-TIER PRICING TABLE
         =================================================================== */}
      {showPricingSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#2C211B]/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setShowPricingSheet(false)}
          role="dialog"
          aria-modal="true"
          aria-label="ตารางราคาโปรโมชั่นกรอบขาว 4×6 นิ้ว"
        >
          <div
            className="flex max-h-[82vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#EDE7E0] px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-[#44352D]">
                  ตารางราคาโปรโมชั่น กรอบขาว 4×6 นิ้ว
                </h3>
                <p className="text-xs text-[#7B685E]">
                  รวมพิมพ์รูปและใส่กรอบเรียบร้อย · ยังไม่รวมค่าจัดส่ง (เริ่มต้น ฿50)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPricingSheet(false)}
                aria-label="ปิดตารางราคา"
                className="flex h-11 w-11 items-center justify-center rounded-full text-[#7B685E] hover:bg-[#FAF8F5]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="sticky top-0 bg-white text-xs text-[#7B685E]">
                  <tr className="border-b border-[#EDE7E0]">
                    <th className="py-2 font-semibold">จำนวน</th>
                    <th className="py-2 text-right font-semibold">ปกติ</th>
                    <th className="py-2 text-right font-semibold">ราคาโปร</th>
                    <th className="py-2 text-right font-semibold">ประหยัด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE7E0]/60">
                  {pricingTable.map((row) => {
                    const active = summary.billablePairs === row.pairs;
                    return (
                      <tr
                        key={row.pairs}
                        className={active ? 'bg-[#FDF1ED] font-bold' : ''}
                      >
                        <td className="py-2.5 pl-1.5 text-[#44352D]">
                          {row.frames} กรอบ{' '}
                          <span className="text-xs font-normal text-[#7B685E]">
                            ({row.pairs} คู่)
                          </span>
                          {active && (
                            <span className="ml-1.5 rounded-full bg-[#B65336] px-1.5 py-0.5 text-[10px] text-white">
                              ที่เลือก
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-right text-[#9B8A80] line-through">
                          ฿{formatBaht(row.normalPrice)}
                        </td>
                        <td className="py-2.5 text-right font-bold text-[#B65336]">
                          ฿{formatBaht(row.promoPrice)}
                        </td>
                        <td className="py-2.5 pr-1.5 text-right font-semibold text-[#52866A]">
                          {row.savings > 0 ? `-฿${formatBaht(row.savings)}` : '–'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          MODAL: OVER-SELECTION GUARD (Never silently bump frame count / price!)
         =================================================================== */}
      {pendingOverSelect && (() => {
        const currentPrice = getPairPromoPrice(pendingOverSelect.currentFrames / 2, product);
        const nextPrice = getPairPromoPrice(pendingOverSelect.neededEvenFrames / 2, product);
        const delta = nextPrice - currentPrice;
        const nextSavings = getPairSavings(pendingOverSelect.neededEvenFrames / 2, product);
        const missingAfterAdd =
          pendingOverSelect.neededEvenFrames -
          (uploadedInVisible.length + pendingOverSelect.files.length);

        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#2C211B]/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
            onClick={() => setPendingOverSelect(null)}
            role="dialog"
            aria-modal="true"
            aria-label="ยืนยันจำนวนกรอบที่ต้องการ"
          >
            <div
              className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl animate-yimory-pop sm:rounded-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex justify-center">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF1ED] px-3 py-1 text-xs font-bold text-[#B65336]">
                  <Sparkles className="h-3.5 w-3.5" />
                  คุณเลือกมา {pendingOverSelect.files.length} รูป
                </span>
              </div>
              <h3 className="text-center text-lg font-bold text-[#44352D]">
                เพิ่มเป็น {pendingOverSelect.neededEvenFrames} กรอบ ราคา ฿{formatBaht(nextPrice)} ไหมคะ?
              </h3>
              <p className="mt-2 text-center text-sm leading-relaxed text-[#7B685E]">
                เพิ่มจาก {pendingOverSelect.currentFrames} กรอบ (+฿{formatBaht(delta)}
                {nextSavings > 0 ? ` · ประหยัดรวม ฿${formatBaht(nextSavings)}` : ''})
                {missingAfterAdd > 0
                  ? ` และจะเหลือกรอบว่างอีก ${missingAfterAdd} กรอบให้ใส่เพิ่มค่ะ`
                  : ''}
              </p>

              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleAcceptOverSelectExpand()}
                  className="flex min-h-[50px] w-full items-center justify-center rounded-2xl bg-[#B65336] px-4 py-3 text-sm sm:text-base font-bold text-white shadow-sm transition hover:bg-[#9D442B]"
                >
                  เพิ่มเป็น {pendingOverSelect.neededEvenFrames} กรอบ (฿{formatBaht(nextPrice)})
                </button>
                {pendingOverSelect.remainingEmpty > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleAcceptOverSelectKeepCurrent()}
                    className="flex min-h-[48px] w-full items-center justify-center rounded-2xl border border-[#EDE7E0] bg-white px-4 py-2.5 text-sm font-semibold text-[#44352D] hover:bg-[#FAF8F5]"
                  >
                    ใช้เฉพาะ {pendingOverSelect.remainingEmpty} รูปแรก (คงเดิม{' '}
                    {pendingOverSelect.currentFrames} กรอบ ฿{formatBaht(currentPrice)})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPendingOverSelect(null)}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-2xl text-sm font-medium text-[#7B685E] hover:text-[#44352D]"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ===================================================================
          MODAL: CONFIRM REDUCE FRAMES (When decreasing frames with photos!)
         =================================================================== */}
      {pendingReduceSlots && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#2C211B]/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={reducingConfirmBusy ? undefined : () => setPendingReduceSlots(null)}
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการลดจำนวนกรอบ"
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base sm:text-lg font-bold text-[#44352D]">
              ยืนยันลดเหลือ {Math.max(2, visibleCount - 2)} กรอบ?
            </h3>
            <p className="mt-1.5 text-sm text-[#7B685E]">
              รูปภาพใน{' '}
              <strong className="text-[#44352D]">
                {pendingReduceSlots.map((s) => s.label_display).join(' และ ')}
              </strong>{' '}
              จะถูกนำออก หากยกเลิกข้อมูลและรูปทั้งหมดจะยังอยู่เหมือนเดิมค่ะ
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={reducingConfirmBusy}
                onClick={() => setPendingReduceSlots(null)}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-[#EDE7E0] bg-white px-4 text-sm font-semibold text-[#44352D]"
              >
                ยกเลิก (เก็บรูปไว้)
              </button>
              <button
                type="button"
                disabled={reducingConfirmBusy}
                onClick={() => void handleConfirmReduceWithDelete()}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-2xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {reducingConfirmBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'ยืนยันลดกรอบและนำรูปออก'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          P2 INTERACTIVE PAN / ZOOM / ORIENTATION CROPPER MODAL
         =================================================================== */}
      {cropSlot && uploadsBySlotId.get(cropSlot.id) && (
        <FrameCropModal
          slot={cropSlot}
          upload={uploadsBySlotId.get(cropSlot.id)!}
          initialTransform={resolveFrameTransform(
            cropSlot.slot_key,
            fieldValues,
            uploadsBySlotId.get(cropSlot.id),
          )}
          isDuplicate={duplicateHashes.has(uploadsBySlotId.get(cropSlot.id)!.file_hash)}
          canSwap={displayedSlots.length > 1}
          deleting={deletingCropSlot}
          onClose={() => setCropSlot(null)}
          onSaveTransform={(next) => handleSaveCropTransform(cropSlot, next)}
          onRequestReplacePhoto={() => onSelectEmptySlot(cropSlot)}
          onRequestSwap={() => onStartSwap(cropSlot.id)}
          onRequestDelete={async () => {
            const targetId = cropSlot.id;
            if (onDemoDeleteSlot) {
              onDemoDeleteSlot(targetId);
              setCropSlot(null);
              return;
            }
            setDeletingCropSlot(true);
            try {
              await deleteSlotUpload(orderCode, token, targetId);
              onUploadDeleted(targetId);
              setCropSlot(null);
            } catch (err) {
              setActionError(err instanceof Error ? err.message : 'ลบรูปไม่สำเร็จ');
            } finally {
              setDeletingCropSlot(false);
            }
          }}
        />
      )}
    </div>
  );
}
