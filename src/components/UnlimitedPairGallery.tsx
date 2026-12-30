import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Images,
  Loader2,
  Minus,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  confirmSlotUpload,
  ensureOrderSlots,
  requestUploadPresignedUrls,
} from '../lib/api';
import {
  LOW_RES_THRESHOLD_PX,
  processImageForUpload,
  uploadBlobToPresignedUrl,
} from '../lib/imageUtils';
import {
  buildPairPricingTable,
  calculateFrame4x6Summary,
} from '../lib/pairPricing';
import type { OrderUpload, ProductSlot } from '../types/domain';

export type FrameOrientation = 'portrait' | 'landscape';

interface UnlimitedPairGalleryProps {
  orderCode: string;
  token: string;
  slots: ProductSlot[];
  uploads: OrderUpload[];
  uploadsBySlotId: Map<string, OrderUpload>;
  duplicateHashes: Set<string>;
  fieldValues: Record<string, string>;
  readOnly: boolean;
  swapSourceSlotId: string | null;
  onSelectSlot: (slot: ProductSlot) => void;
  onChangeOrientation: (slotKey: string, orientation: FrameOrientation) => void;
  onChangeFrameCount?: (nextCount: number) => void;
  onSlotsExpanded: (nextSlots: ProductSlot[]) => void;
  onBatchUploaded: (newUploads: OrderUpload[]) => void;
  externalAddTrigger?: number;
}

function formatBaht(n: number): string {
  return Math.round(n).toLocaleString('th-TH');
}

export function resolveSlotOrientation(
  slotKey: string,
  fieldValues: Record<string, string>,
  upload?: OrderUpload,
): FrameOrientation {
  const saved = fieldValues[`orient_${slotKey}`];
  if (saved === 'landscape' || saved === 'portrait') return saved;
  if (upload?.width && upload?.height && upload.width > upload.height * 1.05) {
    return 'landscape';
  }
  return 'portrait';
}

function parseInitialFrameCount(fieldValues: Record<string, string>): number {
  const raw = parseInt(fieldValues.initial_frame_count ?? '', 10);
  if (!Number.isFinite(raw) || raw < 2) return 2;
  return Math.max(2, Math.ceil(raw / 2) * 2);
}

export function UnlimitedPairGallery({
  orderCode,
  token,
  slots,
  uploads,
  uploadsBySlotId,
  duplicateHashes,
  fieldValues,
  readOnly,
  swapSourceSlotId,
  onSelectSlot,
  onChangeOrientation,
  onChangeFrameCount,
  onSlotsExpanded,
  onBatchUploaded,
  externalAddTrigger = 0,
}: UnlimitedPairGalleryProps) {
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const pricingTable = useMemo(() => buildPairPricingTable(20), []);

  const highestUploadedIndex = useMemo(() => {
    let maxIdx = 0;
    for (const s of slots) {
      if (uploadsBySlotId.has(s.id)) {
        maxIdx = Math.max(maxIdx, s.sort_order + 1);
      }
    }
    return maxIdx;
  }, [slots, uploadsBySlotId]);

  const savedInitialCount = useMemo(
    () => parseInitialFrameCount(fieldValues),
    [fieldValues],
  );

  const minAllowedFrames = Math.max(2, Math.ceil(highestUploadedIndex / 2) * 2);

  const [visibleCount, setVisibleCount] = useState<number>(() =>
    Math.max(savedInitialCount, minAllowedFrames),
  );
  const [showPricingTable, setShowPricingTable] = useState<boolean>(false);
  const [expandingSlots, setExpandingSlots] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  useEffect(() => {
    setVisibleCount(Math.max(savedInitialCount, minAllowedFrames));
  }, [savedInitialCount, minAllowedFrames]);

  useEffect(() => {
    if (externalAddTrigger > 0 && !readOnly) {
      multiInputRef.current?.click();
    }
  }, [externalAddTrigger, readOnly]);

  const sortedSlots = useMemo(
    () => [...slots].sort((a, b) => a.sort_order - b.sort_order),
    [slots],
  );

  // Price preview reflects the larger of chosen frame slots or uploaded photos
  const activeFrameTarget = Math.max(visibleCount, uploads.length);
  const summary = useMemo(
    () => calculateFrame4x6Summary(activeFrameTarget),
    [activeFrameTarget],
  );
  const uploadedSummary = useMemo(
    () => calculateFrame4x6Summary(uploads.length),
    [uploads.length],
  );

  const displayedSlots = useMemo(() => {
    if (readOnly) {
      const uploadedOnly = sortedSlots.filter((s) => uploadsBySlotId.has(s.id));
      return uploadedOnly.length > 0 ? uploadedOnly : sortedSlots.slice(0, 2);
    }
    return sortedSlots.slice(0, Math.min(visibleCount, sortedSlots.length));
  }, [readOnly, sortedSlots, uploadsBySlotId, visibleCount]);

  const ensureCapacity = async (targetCount: number): Promise<ProductSlot[]> => {
    const roundedTarget = Math.max(2, Math.ceil(targetCount / 2) * 2);
    if (roundedTarget <= sortedSlots.length) {
      setVisibleCount(roundedTarget);
      onChangeFrameCount?.(roundedTarget);
      return sortedSlots;
    }

    setExpandingSlots(true);
    setBatchError(null);
    try {
      const { slots: updatedSlots } = await ensureOrderSlots(orderCode, token, roundedTarget);
      onSlotsExpanded(updatedSlots);
      setVisibleCount(roundedTarget);
      onChangeFrameCount?.(roundedTarget);
      return [...updatedSlots].sort((a, b) => a.sort_order - b.sort_order);
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'ไม่สามารถเพิ่มช่องรูปเพิ่มเติมได้');
      return sortedSlots;
    } finally {
      setExpandingSlots(false);
    }
  };

  const handleDecreasePair = () => {
    if (readOnly || visibleCount <= minAllowedFrames) return;
    const nextCount = Math.max(minAllowedFrames, visibleCount - 2);
    setVisibleCount(nextCount);
    onChangeFrameCount?.(nextCount);
  };

  const handleIncreasePair = () => {
    if (readOnly || expandingSlots) return;
    void ensureCapacity(visibleCount + 2);
  };

  const handleTriggerMultiUpload = () => {
    if (readOnly || batchProgress) return;
    setBatchError(null);
    multiInputRef.current?.click();
  };

  const handleMultiFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || readOnly) return;
    const files = Array.from(fileList);
    setBatchError(null);

    try {
      let workingSlots = sortedSlots;
      let emptySlots = workingSlots.filter((s) => !uploadsBySlotId.has(s.id));

      if (emptySlots.length < files.length) {
        const neededTotal = uploads.length + files.length;
        workingSlots = await ensureCapacity(Math.max(neededTotal, workingSlots.length + files.length));
        emptySlots = workingSlots.filter((s) => !uploadsBySlotId.has(s.id));
      }

      const uploadedBatch: OrderUpload[] = [];
      let maxSlotIdxUsed = highestUploadedIndex;

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        const targetSlot = emptySlots[idx];
        if (!targetSlot) break;

        setBatchProgress({ current: idx + 1, total: files.length });

        const processed = await processImageForUpload(file);
        const presigned = await requestUploadPresignedUrls(orderCode, token, {
          slotId: targetSlot.id,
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
          slotId: targetSlot.id,
          originalKey: presigned.originalKey,
          thumbKey: presigned.thumbKey,
          originalFilename: processed.originalFilename,
          fileHash: processed.fileHash,
          mimeType: processed.originalMimeType,
          width: processed.width,
          height: processed.height,
        });

        uploadedBatch.push(upload);
        maxSlotIdxUsed = Math.max(maxSlotIdxUsed, targetSlot.sort_order + 1);
      }

      if (uploadedBatch.length > 0) {
        onBatchUploaded(uploadedBatch);
        const nextVisible = Math.max(visibleCount, Math.ceil(maxSlotIdxUsed / 2) * 2);
        setVisibleCount(nextVisible);
        onChangeFrameCount?.(nextVisible);
      }
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : 'อัปโหลดบางรูปไม่สำเร็จ กรุณาลองใหม่อีกครั้งค่ะ',
      );
    } finally {
      setBatchProgress(null);
      if (multiInputRef.current) multiInputRef.current.value = '';
    }
  };

  const canDecrease = !readOnly && visibleCount > minAllowedFrames;
  // Show milestone upsell cards once customer fills all visible frames (2->4, 4->6, 6+ unlimited)
  const allVisibleFilled = uploads.length >= visibleCount && !uploadedSummary.isOdd;

  return (
    <div className="space-y-4">
      {!readOnly && (
        <input
          ref={multiInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
          className="hidden"
          onChange={(e) => void handleMultiFilesSelected(e.target.files)}
        />
      )}

      {/* Top Summary & Prominent Add-Photo Action Card */}
      <div className="rounded-2xl border border-yimory-border bg-white p-4 sm:p-5 shadow-soft space-y-4">
        {/* Price + Adjustable Frame Count Stepper */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-lg sm:text-xl font-bold text-yimory-ink tabular-nums">
                {summary.billableFrames} กรอบ ({summary.billablePairs} คู่)
              </span>
              <span className="text-xl sm:text-2xl font-bold text-yimory-coral tabular-nums">
                ฿{formatBaht(summary.promoPrice)}
              </span>
              {summary.savings > 0 && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  ประหยัด ฿{formatBaht(summary.savings)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-yimory-muted">
              ใส่รูปแล้ว{' '}
              <strong className="text-yimory-ink">
                {uploads.length}/{visibleCount}
              </strong>{' '}
              รูป • ปรับเพิ่ม-ลดจำนวนกรอบเองได้ตลอด
            </p>
          </div>

          {/* Customer-adjustable Frame Count Stepper (-2 / count / +2) */}
          {!readOnly && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-yimory-border bg-yimory-bg p-1">
              <button
                type="button"
                disabled={!canDecrease}
                onClick={handleDecreasePair}
                aria-label="ลดจำนวนกรอบ 2 กรอบ"
                title={canDecrease ? 'ลด 2 กรอบ' : 'ลบรูปก่อนจึงลดจำนวนกรอบได้'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-yimory-ink shadow-sm transition hover:bg-yimory-sand active:scale-95 disabled:opacity-35"
              >
                <Minus className="h-4 w-4" />
              </button>
              <span className="min-w-[74px] text-center text-xs sm:text-sm font-bold text-yimory-ink tabular-nums">
                {visibleCount} กรอบ
              </span>
              <button
                type="button"
                disabled={expandingSlots}
                onClick={handleIncreasePair}
                aria-label="เพิ่มจำนวนกรอบ 2 กรอบ"
                title="เพิ่มอีก 2 กรอบ (1 คู่)"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-yimory-coral text-white shadow-sm transition hover:bg-yimory-coral-hover active:scale-95 disabled:opacity-50"
              >
                {expandingSlots ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
              </button>
            </div>
          )}
        </div>

        {/* BIG Prominent Full-Width Add Photo CTA Button */}
        {!readOnly && (
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={handleTriggerMultiUpload}
            className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl bg-yimory-coral px-5 py-3.5 text-base sm:text-lg font-bold text-white shadow-[0_8px_22px_rgba(226,137,113,0.36)] transition-all duration-200 hover:bg-yimory-coral-hover hover:shadow-[0_10px_26px_rgba(226,137,113,0.45)] active:scale-[0.98] disabled:opacity-60"
          >
            {batchProgress ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                กำลังอัปโหลดรูปที่ {batchProgress.current}/{batchProgress.total}...
              </>
            ) : (
              <>
                <Images className="h-6 w-6" />
                <span>เพิ่มรูปภาพ (เลือกได้ทีละหลายรูป)</span>
              </>
            )}
          </button>
        )}

        {/* Minimal 3-step price rail + expandable full table */}
        <div className="flex items-center justify-between gap-1.5 border-t border-yimory-border/70 pt-3 text-[11px] sm:text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { frames: 2, label: '2 กรอบ ฿99' },
              { frames: 4, label: '4 กรอบ ฿189' },
              { frames: 6, label: '6 กรอบ ฿269' },
            ].map((step) => {
              const active = activeFrameTarget >= step.frames;
              return (
                <span
                  key={step.frames}
                  className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                    active
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-yimory-sand/70 text-yimory-muted'
                  }`}
                >
                  {active ? '✓ ' : ''}
                  {step.label}
                </span>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setShowPricingTable((v) => !v)}
            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-yimory-muted hover:text-yimory-coral"
          >
            ราคาทั้งหมด
            {showPricingTable ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {showPricingTable && (
          <div className="max-h-52 overflow-y-auto rounded-xl border border-yimory-border bg-yimory-bg/60">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="sticky top-0 bg-yimory-sand/95 text-[11px] text-yimory-brown">
                <tr>
                  <th className="px-3 py-1.5 font-semibold">จำนวน</th>
                  <th className="px-3 py-1.5 text-right font-semibold">ปกติ</th>
                  <th className="px-3 py-1.5 text-right font-semibold">ราคาโปร</th>
                  <th className="px-3 py-1.5 text-right font-semibold">ประหยัด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-yimory-border/60">
                {pricingTable.map((row) => (
                  <tr
                    key={row.pairs}
                    className={
                      summary.billablePairs === row.pairs
                        ? 'bg-yimory-coral-soft/75 font-semibold'
                        : 'bg-white/75'
                    }
                  >
                    <td className="px-3 py-1.5 text-yimory-ink">
                      {row.frames} กรอบ ({row.pairs} คู่)
                    </td>
                    <td className="px-3 py-1.5 text-right text-yimory-muted line-through">
                      ฿{formatBaht(row.normalPrice)}
                    </td>
                    <td className="px-3 py-1.5 text-right font-bold text-yimory-coral">
                      ฿{formatBaht(row.promoPrice)}
                    </td>
                    <td className="px-3 py-1.5 text-right text-emerald-700">
                      {row.savings > 0 ? `-฿${formatBaht(row.savings)}` : '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {batchError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          {batchError}
        </div>
      )}

      {/* Clean 2-Column White 4x6 Frame Grid (Supports Both Portrait 4x6 & Landscape 6x4) */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {displayedSlots.map((slot) => {
          const upload = uploadsBySlotId.get(slot.id);
          const orientation = resolveSlotOrientation(slot.slot_key, fieldValues, upload);
          const isLandscape = orientation === 'landscape';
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
              className="flex flex-col rounded-2xl border border-yimory-border/80 bg-yimory-sand/30 p-2.5 sm:p-3"
            >
              <div className="flex min-h-[210px] sm:min-h-[260px] items-center justify-center">
                <button
                  type="button"
                  onClick={() => onSelectSlot(slot)}
                  className={`group relative overflow-hidden rounded-lg bg-white p-2 sm:p-2.5 shadow-[0_10px_24px_rgba(90,64,50,0.12)] ring-1 transition-all duration-200 active:scale-[0.98] ${
                    isLandscape ? 'w-full' : 'w-[80%] sm:w-[76%]'
                  } ${
                    isSwapSource
                      ? 'ring-2 ring-yimory-coral'
                      : isSwapTarget
                        ? 'ring-2 ring-dashed ring-yimory-coral'
                        : upload
                          ? 'ring-[#E5DCD0] hover:-translate-y-0.5'
                          : 'ring-dashed ring-yimory-border hover:ring-yimory-coral'
                  }`}
                >
                  <div
                    className={`relative w-full overflow-hidden rounded-[4px] bg-yimory-bg transition-all duration-200 ${
                      isLandscape ? 'aspect-[3/2]' : 'aspect-[2/3]'
                    }`}
                  >
                    {upload?.thumb_url ? (
                      <img
                        src={upload.thumb_url}
                        alt={slot.label_display}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-2 text-center">
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-yimory-coral text-white shadow-sm transition group-hover:scale-110">
                          <ImagePlus className="h-5 w-5" />
                        </span>
                        <span className="text-xs sm:text-sm font-bold text-yimory-ink">
                          เพิ่มรูป #{slot.sort_order + 1}
                        </span>
                      </div>
                    )}

                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-yimory-ink shadow-sm">
                      #{slot.sort_order + 1}
                    </span>

                    {(isDup || isLowRes) && (
                      <span
                        title={isDup ? 'รูปซ้ำกับกรอบอื่น' : 'ความละเอียดค่อนข้างต่ำ'}
                        className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-sm"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                      </span>
                    )}

                    {isSwapTarget && (
                      <span className="absolute inset-0 flex items-center justify-center bg-yimory-coral/20">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-yimory-coral shadow">
                          <ArrowLeftRight className="h-3 w-3" />
                          สลับ
                        </span>
                      </span>
                    )}
                  </div>
                </button>
              </div>

              {/* Simple 1-Tap Portrait / Landscape Toggle per Frame */}
              <div className="mt-2.5 flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-yimory-brown">
                  กรอบ {slot.sort_order + 1}
                </span>

                {readOnly ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-yimory-muted ring-1 ring-yimory-border">
                    {isLandscape ? (
                      <>
                        <RectangleHorizontal className="h-3 w-3" />
                        แนวนอน
                      </>
                    ) : (
                      <>
                        <RectangleVertical className="h-3 w-3" />
                        แนวตั้ง
                      </>
                    )}
                  </span>
                ) : (
                  <div className="inline-flex rounded-full bg-white p-0.5 ring-1 ring-yimory-border">
                    <button
                      type="button"
                      onClick={() => onChangeOrientation(slot.slot_key, 'portrait')}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold transition ${
                        !isLandscape
                          ? 'bg-yimory-ink text-white'
                          : 'text-yimory-muted hover:text-yimory-ink'
                      }`}
                      title="กรอบแนวตั้ง 4×6"
                    >
                      <RectangleVertical className="h-3 w-3" />
                      ตั้ง
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeOrientation(slot.slot_key, 'landscape')}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold transition ${
                        isLandscape
                          ? 'bg-yimory-ink text-white'
                          : 'text-yimory-muted hover:text-yimory-ink'
                      }`}
                      title="กรอบแนวนอน 6×4"
                    >
                      <RectangleHorizontal className="h-3 w-3" />
                      นอน
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* =====================================================================
          CLEAN SINGLE-CTA UPSELL CARD (Prominent full-width button on mobile!)
         ===================================================================== */}
      {!readOnly && uploadedSummary.isOdd && (
        <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/85 p-4">
          <div>
            <p className="text-sm sm:text-base font-bold text-amber-950">
              อีกแค่ 1 รูป ครบ {uploadedSummary.billableFrames} กรอบพอดี (฿{formatBaht(uploadedSummary.promoPrice)})
            </p>
            <p className="text-xs text-amber-900/80">
              ใส่เพิ่มอีก 1 รูปจะได้กรอบครบคู่โดยไม่เสียเงินเพิ่มค่ะ
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress)}
            onClick={handleTriggerMultiUpload}
            className="btn-primary min-h-[48px] w-full rounded-2xl text-sm sm:text-base font-bold"
          >
            <Plus className="h-5 w-5" />
            เพิ่มอีก 1 รูปให้ครบคู่
          </button>
        </div>
      )}

      {!readOnly && allVisibleFilled && uploads.length === 2 && (
        <div className="space-y-3 rounded-2xl border-2 border-yimory-coral/50 bg-gradient-to-r from-yimory-coral-soft/80 via-white to-yimory-sun-soft/60 p-4 sm:p-5 shadow-soft animate-yimory-pop">
          <div>
            <span className="inline-block rounded-full bg-yimory-coral px-2.5 py-0.5 text-[11px] font-bold text-white">
              ⭐ แนะนำ • เพิ่มอีกแค่ ฿90
            </span>
            <p className="mt-1.5 text-base sm:text-lg font-bold text-yimory-brown">
              เพิ่มอีก 2 รูป เป็น 4 กรอบ เพียง ฿189
            </p>
            <p className="text-xs sm:text-sm text-yimory-muted">
              จากปกติ <span className="line-through">฿198</span> • ประหยัดทันที ฿9 (เฉลี่ยกรอบละ 47.25.-)
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={handleTriggerMultiUpload}
            className="btn-primary min-h-[50px] w-full rounded-2xl text-base font-bold"
          >
            <Plus className="h-5 w-5" />
            เพิ่มอีก 2 รูป (รวม 4 กรอบ ฿189)
          </button>
        </div>
      )}

      {!readOnly && allVisibleFilled && uploads.length === 4 && (
        <div className="space-y-3 rounded-2xl border-2 border-emerald-400/70 bg-gradient-to-r from-emerald-50/90 via-white to-yimory-coral-soft/60 p-4 sm:p-5 shadow-soft animate-yimory-pop">
          <div>
            <span className="inline-block rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
              🔥 คุ้มสุด! คู่ที่ 3 เพิ่มแค่ +฿80
            </span>
            <p className="mt-1.5 text-base sm:text-lg font-bold text-yimory-brown">
              เพิ่มอีก 2 รูป เป็น 6 กรอบ เพียง ฿269
            </p>
            <p className="text-xs sm:text-sm text-yimory-muted">
              ประหยัดรวม <strong className="text-emerald-700">฿28</strong> • คู่เพิ่มตกกรอบละ 40.- เท่านั้น
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={handleTriggerMultiUpload}
            className="btn-primary min-h-[50px] w-full rounded-2xl text-base font-bold"
          >
            <Plus className="h-5 w-5" />
            เพิ่มอีก 2 รูป (+฿80 • รวม 6 กรอบ ฿269)
          </button>
        </div>
      )}

      {!readOnly && allVisibleFilled && uploads.length >= 6 && (
        <div className="space-y-3 rounded-2xl border border-emerald-300 bg-emerald-50/65 p-4">
          <div>
            <p className="text-sm sm:text-base font-bold text-emerald-900">
              🎉 ได้เรทสุดคุ้ม +฿80/คู่แล้ว (ประหยัดรวม ฿{formatBaht(uploadedSummary.savings)})
            </p>
            <p className="text-xs text-yimory-muted">
              เพิ่มอีก 2 รูปเป็น {uploadedSummary.nextFrames} กรอบ เพียง ฿{formatBaht(uploadedSummary.nextPromoPrice)} — เพิ่มได้ไม่จำกัด
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={handleTriggerMultiUpload}
            className="btn-primary min-h-[50px] w-full rounded-2xl text-base font-bold"
          >
            <Plus className="h-5 w-5" />
            เพิ่มรูปอีก (+฿80/คู่)
          </button>
        </div>
      )}
    </div>
  );
}
