import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Flame,
  ImagePlus,
  Images,
  Loader2,
  Minus,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  RotateCw,
  Sparkles,
  Star,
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
  /** Optional override for local interactive preview demo */
  onCustomAddPhotos?: (suggestedCount: number) => void;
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
  onCustomAddPhotos,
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

  const handleTriggerMultiUpload = (suggestedCount = 2) => {
    if (readOnly || batchProgress) return;
    setBatchError(null);
    if (onCustomAddPhotos) {
      onCustomAddPhotos(suggestedCount);
      return;
    }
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

      {/* Top Summary & Balanced Control Card */}
      <div className="rounded-2xl border border-yimory-border bg-white p-4 sm:p-5 shadow-soft space-y-3.5">
        {/* Row 1: Symmetrical Price Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-lg sm:text-xl font-bold text-yimory-ink tabular-nums">
                {summary.billableFrames} กรอบ ({summary.billablePairs} คู่)
              </span>
              <span className="text-xl sm:text-2xl font-extrabold text-[#A65D45] tabular-nums">
                ฿{formatBaht(summary.promoPrice)}
              </span>
              {summary.savings > 0 && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  ประหยัด ฿{formatBaht(summary.savings)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-yimory-muted">
              ปรับแนวตั้ง/แนวนอนอัตโนมัติตามรูป หรือแตะสลับเองได้ทุกกรอบ
            </p>
          </div>
          <span className="rounded-full bg-yimory-sand/80 px-3 py-1 text-xs font-semibold text-yimory-brown tabular-nums">
            ใส่แล้ว {uploads.length}/{visibleCount} รูป
          </span>
        </div>

        {/* Row 2: Symmetrical Full-Width Frame Count Stepper (Balanced Left & Right!) */}
        {!readOnly && (
          <div className="grid grid-cols-3 items-center gap-2 rounded-2xl border border-yimory-border bg-yimory-bg/85 p-1.5">
            <button
              type="button"
              disabled={!canDecrease}
              onClick={handleDecreasePair}
              className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-yimory-border bg-white px-2.5 py-2 text-xs sm:text-sm font-semibold text-yimory-ink shadow-sm transition hover:bg-yimory-sand/60 active:scale-[0.97] disabled:opacity-40"
            >
              <Minus className="h-4 w-4" />
              <span>ลด 2 กรอบ</span>
            </button>

            <div className="text-center">
              <p className="text-sm sm:text-base font-bold text-yimory-ink tabular-nums leading-tight">
                {visibleCount} กรอบ
              </p>
              <p className="text-[10px] sm:text-[11px] text-yimory-muted">
                {Math.ceil(visibleCount / 2)} คู่
              </p>
            </div>

            <button
              type="button"
              disabled={expandingSlots}
              onClick={handleIncreasePair}
              className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-[#A65D45]/40 bg-white px-2.5 py-2 text-xs sm:text-sm font-semibold text-[#A65D45] shadow-sm transition hover:bg-[#FDF1ED] active:scale-[0.97] disabled:opacity-50"
            >
              {expandingSlots ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>เพิ่ม 2 กรอบ</span>
            </button>
          </div>
        )}

        {/* Row 3: High-Contrast Bold Warm Terracotta Primary Upload CTA */}
        {!readOnly && (
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={() => handleTriggerMultiUpload(2)}
            className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#B8563A] to-[#96422B] px-5 py-3.5 text-base sm:text-lg font-bold text-white shadow-[0_10px_24px_rgba(166,93,69,0.36)] transition-all duration-200 hover:brightness-105 hover:shadow-[0_12px_28px_rgba(166,93,69,0.44)] active:scale-[0.98] disabled:opacity-60"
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

        {/* Row 4: Clean 3-Tier Price Rail + Full Pricing Table Toggle */}
        <div className="flex items-center justify-between gap-1.5 border-t border-yimory-border/70 pt-3 text-[11px] sm:text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { frames: 2, label: '2 กรอบ ฿99' },
              { frames: 4, label: '⭐ 4 กรอบ ฿189' },
              { frames: 6, label: '🔥 6 กรอบ ฿269' },
            ].map((step) => {
              const active = uploads.length >= step.frames;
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
            className="inline-flex shrink-0 items-center gap-0.5 font-medium text-yimory-muted hover:text-[#A65D45]"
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
                    <td className="px-3 py-1.5 text-right font-bold text-[#A65D45]">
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

      {/* Clean 2-Column White 4x6 Frame Grid (Auto + 1-Tap Orientation Flip) */}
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
              <div className="flex min-h-[210px] sm:min-h-[255px] items-center justify-center">
                <button
                  type="button"
                  onClick={() => onSelectSlot(slot)}
                  className={`group relative overflow-hidden rounded-lg bg-white p-2 sm:p-2.5 shadow-[0_10px_24px_rgba(90,64,50,0.12)] ring-1 transition-all duration-200 active:scale-[0.98] ${
                    isLandscape ? 'w-full' : 'w-[80%] sm:w-[76%]'
                  } ${
                    isSwapSource
                      ? 'ring-2 ring-[#A65D45]'
                      : isSwapTarget
                        ? 'ring-2 ring-dashed ring-[#A65D45]'
                        : upload
                          ? 'ring-[#E5DCD0] hover:-translate-y-0.5'
                          : 'ring-dashed ring-yimory-border hover:ring-[#A65D45]'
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
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#A65D45] text-white shadow-sm transition group-hover:scale-110">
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
                      <span className="absolute inset-0 flex items-center justify-center bg-[#A65D45]/20">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#A65D45] shadow">
                          <ArrowLeftRight className="h-3 w-3" />
                          สลับ
                        </span>
                      </span>
                    )}
                  </div>
                </button>
              </div>

              {/* Intuitive 1-Tap Orientation Flip Button (Big, clear icon + label!) */}
              <div className="mt-2.5">
                {readOnly ? (
                  <div className="flex items-center justify-between px-1 text-[11px]">
                    <span className="font-semibold text-yimory-brown">
                      กรอบที่ {slot.sort_order + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-semibold text-yimory-muted ring-1 ring-yimory-border">
                      {isLandscape ? (
                        <>
                          <RectangleHorizontal className="h-3.5 w-3.5" />
                          แนวนอน 6×4
                        </>
                      ) : (
                        <>
                          <RectangleVertical className="h-3.5 w-3.5" />
                          แนวตั้ง 4×6
                        </>
                      )}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeOrientation(
                        slot.slot_key,
                        isLandscape ? 'portrait' : 'landscape',
                      )
                    }
                    className="flex min-h-[38px] w-full items-center justify-between gap-1.5 rounded-xl border border-yimory-border bg-white px-2.5 py-1.5 text-xs font-semibold text-yimory-ink shadow-sm transition hover:border-[#A65D45]/50 hover:bg-[#FDF1ED]/60 active:scale-[0.97]"
                    title="แตะเพื่อสลับกรอบแนวตั้ง / แนวนอน"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {isLandscape ? (
                        <>
                          <RectangleHorizontal className="h-4 w-4 text-[#A65D45]" />
                          <span>แนวนอน</span>
                        </>
                      ) : (
                        <>
                          <RectangleVertical className="h-4 w-4 text-[#A65D45]" />
                          <span>แนวตั้ง</span>
                        </>
                      )}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-yimory-sand/80 px-2 py-0.5 text-[10px] font-semibold text-yimory-brown">
                      <RotateCw className="h-3 w-3" />
                      สลับ
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* =====================================================================
          PLUS SALE / UPSELL ENGINE (Always visible & responsive at every stage!)
         ===================================================================== */}

      {/* Stage 0: Before uploading 2 photos -> Clear warm teaser of Plus Sale tiers */}
      {!readOnly && uploads.length === 0 && (
        <div className="rounded-2xl border border-yimory-border bg-gradient-to-r from-[#FDF1ED]/70 via-white to-yimory-sun-soft/50 px-4 py-3.5 text-xs sm:text-sm text-yimory-brown">
          <div className="flex items-start gap-2.5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#A65D45]" />
            <p className="leading-relaxed">
              <strong className="text-yimory-ink">ยิ่งเพิ่มรูป ยิ่งประหยัด!</strong>{' '}
              2 กรอบ <strong>฿99</strong> • 4 กรอบเหลือ <strong>฿189</strong> (ประหยัด ฿9) • 6 กรอบเหลือ{' '}
              <strong className="text-[#A65D45]">฿269</strong> (ประหยัด ฿28)
            </p>
          </div>
        </div>
      )}

      {/* Odd count nudge (1, 3, 5, 7... photos) */}
      {!readOnly && uploadedSummary.isOdd && (
        <div className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50/85 p-4 shadow-soft animate-yimory-pop">
          <div>
            <p className="text-sm sm:text-base font-bold text-amber-950">
              ✨ อีกแค่ 1 รูป ครบ {uploadedSummary.billableFrames} กรอบพอดี (฿{formatBaht(uploadedSummary.promoPrice)})
            </p>
            <p className="text-xs text-amber-900/80">
              ใส่เพิ่มอีก 1 รูปจะได้กรอบครบคู่โดยไม่เสียเงินเพิ่มค่ะ
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress)}
            onClick={() => handleTriggerMultiUpload(1)}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8563A] to-[#96422B] px-4 py-3 text-sm sm:text-base font-bold text-white shadow-md transition hover:brightness-105 active:scale-[0.98]"
          >
            <Plus className="h-5 w-5" />
            เพิ่มอีก 1 รูปให้ครบคู่
          </button>
        </div>
      )}

      {/* PLUS SALE STAGE 1: Completed 2 photos -> Push warmly to 4 frames (+฿90)! */}
      {!readOnly && uploads.length === 2 && (
        <div className="space-y-3 rounded-2xl border-2 border-[#A65D45]/55 bg-gradient-to-br from-[#FDF1ED] via-white to-yimory-sun-soft/65 p-4 sm:p-5 shadow-frame animate-yimory-pop">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#A65D45] px-3 py-1 text-[11px] font-bold text-white shadow-sm">
              <Star className="h-3.5 w-3.5 fill-current" />
              โปรเพิ่มคู่ยอดนิยม • เพิ่มอีกแค่ ฿90
            </span>
            <p className="mt-2 text-base sm:text-lg font-bold text-yimory-brown">
              ครบ 2 รูปแล้ว! เพิ่มอีก 2 รูปเป็น 4 กรอบ เพียง ฿189
            </p>
            <p className="mt-0.5 text-xs sm:text-sm text-yimory-muted">
              จากปกติ <span className="line-through">฿198</span> • ประหยัดทันที{' '}
              <strong className="text-emerald-700">฿9</strong> (เฉลี่ยกรอบละ 47.25.-) 🤍
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={() => handleTriggerMultiUpload(2)}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8563A] to-[#96422B] px-5 py-3 text-base font-bold text-white shadow-[0_8px_20px_rgba(166,93,69,0.34)] transition hover:brightness-105 active:scale-[0.98]"
          >
            <Plus className="h-5 w-5" />
            เพิ่มอีก 2 รูป (รวม 4 กรอบ ฿189)
          </button>
        </div>
      )}

      {/* PLUS SALE STAGE 2: Completed 4 photos -> Push strongly to 6 frames (+฿80 drop)! */}
      {!readOnly && uploads.length === 4 && (
        <div className="space-y-3 rounded-2xl border-2 border-emerald-500/65 bg-gradient-to-br from-emerald-50/90 via-white to-[#FDF1ED]/80 p-4 sm:p-5 shadow-frame animate-yimory-pop">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                🎉 ประหยัดไปแล้ว ฿9
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#A65D45] px-2.5 py-0.5 text-[11px] font-bold text-white">
                <Flame className="h-3.5 w-3.5" />
                คู่ที่ 3 ลดแรงสุด +฿80!
              </span>
            </div>
            <p className="mt-2 text-base sm:text-lg font-bold text-yimory-brown">
              เพิ่มอีก 2 รูปเป็น 6 กรอบ จ่ายเพิ่มแค่ ฿80 เท่านั้น!
            </p>
            <p className="mt-0.5 text-xs sm:text-sm text-yimory-muted">
              รวม 6 กรอบเพียง <strong className="text-[#A65D45]">฿269</strong> • ประหยัดรวม{' '}
              <strong className="text-emerald-700">฿28</strong> (คู่เพิ่มตกกรอบละ 40.- เท่านั้น 🌷)
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={() => handleTriggerMultiUpload(2)}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8563A] to-[#96422B] px-5 py-3 text-base font-bold text-white shadow-[0_8px_20px_rgba(166,93,69,0.34)] transition hover:brightness-105 active:scale-[0.98]"
          >
            <Flame className="h-5 w-5" />
            รับโปรเพิ่มอีก 2 รูป (+฿80 • รวม 6 กรอบ ฿269)
          </button>
        </div>
      )}

      {/* PLUS SALE STAGE 3: 6+ photos (Unlimited pairs at +฿80/pair!) */}
      {!readOnly && uploads.length >= 6 && !uploadedSummary.isOdd && (
        <div className="space-y-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-4 shadow-soft">
          <div>
            <p className="text-sm sm:text-base font-bold text-emerald-900">
              🎉 ปลดล็อกเรทสุดคุ้ม +฿80/คู่แล้ว! (ประหยัดรวม ฿{formatBaht(uploadedSummary.savings)})
            </p>
            <p className="text-xs text-yimory-muted">
              เพิ่มอีก 2 รูปเป็น {uploadedSummary.nextFrames} กรอบ เพียง ฿{formatBaht(uploadedSummary.nextPromoPrice)} — เพิ่มได้ไม่จำกัดเลยค่ะ
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={() => handleTriggerMultiUpload(2)}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#B8563A] to-[#96422B] px-5 py-3 text-base font-bold text-white shadow-md transition hover:brightness-105 active:scale-[0.98]"
          >
            <Plus className="h-5 w-5" />
            เพิ่มรูปอีก (+฿80/คู่ • ประหยัดเพิ่มอีก ฿19)
          </button>
        </div>
      )}
    </div>
  );
}
