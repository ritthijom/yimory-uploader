import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Flame,
  ImagePlus,
  Images,
  Loader2,
  Plus,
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

interface UnlimitedPairGalleryProps {
  orderCode: string;
  token: string;
  slots: ProductSlot[];
  uploads: OrderUpload[];
  uploadsBySlotId: Map<string, OrderUpload>;
  duplicateHashes: Set<string>;
  readOnly: boolean;
  swapSourceSlotId: string | null;
  onSelectSlot: (slot: ProductSlot) => void;
  onSlotsExpanded: (nextSlots: ProductSlot[]) => void;
  onBatchUploaded: (newUploads: OrderUpload[]) => void;
  /** Optional external trigger counter to open multi-photo picker from pre-submit upsell modal */
  externalAddTrigger?: number;
}

function formatBaht(n: number): string {
  return Math.round(n).toLocaleString('th-TH');
}

export function UnlimitedPairGallery({
  orderCode,
  token,
  slots,
  uploads,
  uploadsBySlotId,
  duplicateHashes,
  readOnly,
  swapSourceSlotId,
  onSelectSlot,
  onSlotsExpanded,
  onBatchUploaded,
  externalAddTrigger = 0,
}: UnlimitedPairGalleryProps) {
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const pricingTable = useMemo(() => buildPairPricingTable(20), []);

  // Highest 1-based slot index that currently has an upload
  const highestUploadedIndex = useMemo(() => {
    let maxIdx = 0;
    for (const s of slots) {
      if (uploadsBySlotId.has(s.id)) {
        maxIdx = Math.max(maxIdx, s.sort_order + 1);
      }
    }
    return maxIdx;
  }, [slots, uploadsBySlotId]);

  // Number of visible slots in customer view (starts at 2 frames = 1 pair, expands cleanly in pairs)
  const [visibleCount, setVisibleCount] = useState<number>(() =>
    Math.max(2, Math.ceil(highestUploadedIndex / 2) * 2),
  );
  const [showPricingTable, setShowPricingTable] = useState<boolean>(false);
  const [expandingSlots, setExpandingSlots] = useState<boolean>(false);

  // Batch upload progress state
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    stage: string;
  } | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  useEffect(() => {
    const minNeeded = Math.max(2, Math.ceil(highestUploadedIndex / 2) * 2);
    setVisibleCount((prev) => Math.max(prev, minNeeded));
  }, [highestUploadedIndex]);

  // Allow parent (e.g. pre-submit gentle upsell modal) to trigger multi-photo picker directly
  useEffect(() => {
    if (externalAddTrigger > 0 && !readOnly) {
      multiInputRef.current?.click();
    }
  }, [externalAddTrigger, readOnly]);

  const sortedSlots = useMemo(
    () => [...slots].sort((a, b) => a.sort_order - b.sort_order),
    [slots],
  );

  const summary = useMemo(
    () => calculateFrame4x6Summary(uploads.length),
    [uploads.length],
  );

  // In read-only mode (after submit / admin drawer), show only uploaded frames cleanly
  const displayedSlots = useMemo(() => {
    if (readOnly) {
      const uploadedOnly = sortedSlots.filter((s) => uploadsBySlotId.has(s.id));
      return uploadedOnly.length > 0 ? uploadedOnly : sortedSlots.slice(0, 2);
    }
    return sortedSlots.slice(0, Math.min(visibleCount, sortedSlots.length));
  }, [readOnly, sortedSlots, uploadsBySlotId, visibleCount]);

  // Group displayed slots into pairs (คู่ที่ 1, คู่ที่ 2, คู่ที่ 3, ...)
  const slotPairs = useMemo(() => {
    const groups: { pairNumber: number; slots: ProductSlot[] }[] = [];
    for (let i = 0; i < displayedSlots.length; i += 2) {
      groups.push({
        pairNumber: Math.floor(i / 2) + 1,
        slots: displayedSlots.slice(i, i + 2),
      });
    }
    return groups;
  }, [displayedSlots]);

  // Ensure enough DB slots exist before revealing or batch uploading
  const ensureCapacity = async (targetCount: number): Promise<ProductSlot[]> => {
    const roundedTarget = Math.max(2, Math.ceil(targetCount / 2) * 2);
    if (roundedTarget <= sortedSlots.length) {
      setVisibleCount((prev) => Math.max(prev, roundedTarget));
      return sortedSlots;
    }

    setExpandingSlots(true);
    setBatchError(null);
    try {
      const { slots: updatedSlots } = await ensureOrderSlots(orderCode, token, roundedTarget);
      onSlotsExpanded(updatedSlots);
      setVisibleCount((prev) => Math.max(prev, roundedTarget));
      return [...updatedSlots].sort((a, b) => a.sort_order - b.sort_order);
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'ไม่สามารถเพิ่มช่องรูปเพิ่มเติมได้');
      return sortedSlots;
    } finally {
      setExpandingSlots(false);
    }
  };

  const handleOpenPairSlots = async (targetCount: number) => {
    await ensureCapacity(targetCount);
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
      // Find existing empty slots first, then expand dynamically if customer selected more files!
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

        setBatchProgress({
          current: idx + 1,
          total: files.length,
          stage: 'กำลังเตรียมรูปภาพ...',
        });

        const processed = await processImageForUpload(file, (stage) => {
          if (stage === 'converting') {
            setBatchProgress({
              current: idx + 1,
              total: files.length,
              stage: 'กำลังแปลงไฟล์ HEIC...',
            });
          } else if (stage === 'thumbnail') {
            setBatchProgress({
              current: idx + 1,
              total: files.length,
              stage: 'กำลังสร้างภาพตัวอย่าง...',
            });
          }
        });

        setBatchProgress({
          current: idx + 1,
          total: files.length,
          stage: 'กำลังอัปโหลดรูปความละเอียดเต็ม...',
        });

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
        setVisibleCount((prev) => Math.max(prev, Math.ceil(maxSlotIdxUsed / 2) * 2));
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

  // Determine which contextual upsell card to highlight
  const showPair1To2Upsell = !readOnly && uploads.length === 2;
  const showPair2To3Upsell = !readOnly && uploads.length === 4;
  const showOddNudge = !readOnly && summary.isOdd;
  const showUnlimitedAddMore = !readOnly && uploads.length >= 6 && !summary.isOdd;

  return (
    <div className="space-y-4">
      {/* Hidden Multi-Photo File Input */}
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

      {/* Hero Tier Progress & Live Savings Summary Card */}
      <div className="rounded-2xl border border-yimory-border bg-white p-4 shadow-soft sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-yimory-coral">
              🤍 ยิ่งสั่งเยอะ ยิ่งประหยัด • เพิ่มรูปได้ไม่จำกัด
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="text-lg sm:text-xl font-bold text-yimory-ink tabular-nums">
                {uploads.length === 0
                  ? 'เริ่มต้น 2 กรอบ ฿99'
                  : `${uploads.length} รูป (${summary.billablePairs} คู่ / ${summary.billableFrames} กรอบ)`}
              </span>
              {uploads.length > 0 && (
                <span className="text-lg sm:text-xl font-bold text-yimory-coral tabular-nums">
                  ฿{formatBaht(summary.promoPrice)}
                </span>
              )}
              {summary.savings > 0 && (
                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                  ประหยัด ฿{formatBaht(summary.savings)}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-yimory-muted">
              {uploads.length > 0
                ? `เฉลี่ยเพียงกรอบละ ฿${summary.pricePerFrame.toFixed(summary.pricePerFrame % 1 === 0 ? 0 : 2)} (รวมพิมพ์รูป + ใส่กรอบขาวเรียบร้อย • ยังไม่รวมค่าส่ง)`
                : 'เลือกรูปต่างกันได้ทุกกรอบ รวมพิมพ์รูปและใส่กรอบขาว 4×6 นิ้วเรียบร้อย'}
            </p>
          </div>

          {!readOnly && (
            <button
              type="button"
              disabled={Boolean(batchProgress) || expandingSlots}
              onClick={handleTriggerMultiUpload}
              className="btn-primary px-4 py-2.5 text-xs sm:text-sm"
            >
              {batchProgress ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังอัปโหลด {batchProgress.current}/{batchProgress.total}
                </>
              ) : (
                <>
                  <Images className="h-4 w-4" />
                  เลือกหลายรูปพร้อมกัน
                </>
              )}
            </button>
          )}
        </div>

        {/* 3 Hero Marketing Tiers (Clickable to jump right to 2 / 4 / 6 frames!) */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          {[
            {
              frames: 2,
              price: 99,
              tag: 'เริ่มต้น',
              sub: 'กรอบละ 49.5.-',
              highlight: false,
            },
            {
              frames: 4,
              price: 189,
              tag: '⭐ แนะนำ',
              sub: 'ประหยัด ฿9',
              highlight: true,
            },
            {
              frames: 6,
              price: 269,
              tag: '🔥 คุ้มสุด',
              sub: 'ประหยัด ฿28',
              highlight: false,
            },
          ].map((tier) => {
            const reached = uploads.length >= tier.frames;
            const isCurrent =
              (tier.frames === 2 && uploads.length > 0 && uploads.length <= 2) ||
              (tier.frames === 4 && uploads.length >= 3 && uploads.length <= 4) ||
              (tier.frames === 6 && uploads.length >= 5);

            return (
              <button
                key={tier.frames}
                type="button"
                disabled={readOnly || expandingSlots}
                onClick={() => void handleOpenPairSlots(tier.frames)}
                className={`relative flex flex-col items-center rounded-2xl border px-2 py-2.5 text-center transition-all active:scale-[0.97] ${
                  isCurrent
                    ? 'border-yimory-coral bg-yimory-coral-soft/75 ring-1 ring-yimory-coral/35'
                    : reached
                      ? 'border-emerald-300 bg-emerald-50/60'
                      : tier.highlight
                        ? 'border-yimory-coral/40 bg-yimory-bg/70 hover:border-yimory-coral'
                        : 'border-yimory-border bg-yimory-bg/50 hover:border-yimory-coral/50'
                }`}
              >
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold leading-none ${
                    reached
                      ? 'bg-emerald-600 text-white'
                      : tier.highlight
                        ? 'bg-yimory-coral text-white'
                        : 'bg-yimory-sand text-yimory-brown'
                  }`}
                >
                  {reached ? '✓ ครบแล้ว' : tier.tag}
                </span>
                <p className="mt-1.5 text-xs sm:text-sm font-bold text-yimory-ink">
                  {tier.frames} กรอบ
                </p>
                <p className="text-sm sm:text-base font-extrabold text-yimory-coral tabular-nums">
                  ฿{tier.price}
                </p>
                <p className="text-[10px] sm:text-[11px] font-medium text-yimory-muted">
                  {tier.sub}
                </p>
              </button>
            );
          })}
        </div>

        {/* Collapsible Full Pricing Table (2–40+ frames) */}
        <div className="mt-3 border-t border-yimory-border/70 pt-2.5">
          <button
            type="button"
            onClick={() => setShowPricingTable((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-yimory-muted hover:text-yimory-coral"
          >
            <span>ดูตารางราคาโปรโมชั่นทั้งหมด (2–40+ กรอบ • คู่ที่ 3 ขึ้นไปเพิ่มแค่ +฿80/คู่)</span>
            {showPricingTable ? (
              <ChevronUp className="h-4 w-4 shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" />
            )}
          </button>

          {showPricingTable && (
            <div className="mt-2.5 max-h-56 overflow-y-auto rounded-xl border border-yimory-border bg-yimory-bg/60">
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="sticky top-0 bg-yimory-sand/95 text-[11px] text-yimory-brown">
                  <tr>
                    <th className="px-3 py-2 font-semibold">จำนวน</th>
                    <th className="px-3 py-2 text-right font-semibold">ปกติ</th>
                    <th className="px-3 py-2 text-right font-semibold">ราคาโปร</th>
                    <th className="px-3 py-2 text-right font-semibold">ประหยัด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-yimory-border/60">
                  {pricingTable.map((row) => {
                    const active = uploads.length > 0 && summary.billablePairs === row.pairs;
                    return (
                      <tr
                        key={row.pairs}
                        className={active ? 'bg-yimory-coral-soft/70 font-semibold' : 'bg-white/70'}
                      >
                        <td className="px-3 py-1.5 text-yimory-ink">
                          {row.pairs} คู่ ({row.frames} กรอบ)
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Batch Upload Progress Banner */}
      {batchProgress && (
        <div className="rounded-2xl border border-yimory-coral/40 bg-yimory-coral-soft/70 p-4">
          <div className="mb-2 flex items-center justify-between text-xs sm:text-sm font-semibold text-yimory-ink">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
              {batchProgress.stage} ({batchProgress.current}/{batchProgress.total} รูป)
            </span>
            <span>{Math.round((batchProgress.current / batchProgress.total) * 100)}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/80">
            <div
              className="h-full rounded-full bg-gradient-to-r from-yimory-coral to-yimory-sun transition-all duration-300"
              style={{
                width: `${Math.round((batchProgress.current / batchProgress.total) * 100)}%`,
              }}
            />
          </div>
        </div>
      )}

      {batchError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          {batchError}
        </div>
      )}

      {/* White Minimal 4x6 Frame Pairs Gallery */}
      <div className="space-y-4">
        {slotPairs.map((pair) => {
          const pairLabel =
            pair.pairNumber === 1
              ? 'คู่ที่ 1 (฿99)'
              : pair.pairNumber === 2
                ? 'คู่ที่ 2 (+฿90 • รวม ฿189)'
                : `คู่ที่ ${pair.pairNumber} (+฿80 • เรทสุดคุ้ม)`;

          return (
            <div
              key={pair.pairNumber}
              className="rounded-2xl border border-yimory-border/90 bg-gradient-to-b from-yimory-sand/35 to-yimory-bg/70 p-3.5 sm:p-4"
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-semibold text-yimory-brown">
                  🤍 {pairLabel}
                </span>
                <span className="text-[11px] text-yimory-muted">
                  กรอบขาว 4×6 นิ้ว
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {pair.slots.map((slot) => {
                  const upload = uploadsBySlotId.get(slot.id);
                  const isDup = Boolean(upload && duplicateHashes.has(upload.file_hash));
                  const isLowRes = Boolean(
                    upload &&
                      ((upload.width && upload.width < LOW_RES_THRESHOLD_PX) ||
                        (upload.height && upload.height < LOW_RES_THRESHOLD_PX)),
                  );
                  const isLandscape = Boolean(
                    upload?.width && upload?.height && upload.width > upload.height * 1.08,
                  );
                  const isSwapSource = swapSourceSlotId === slot.id;
                  const isSwapTarget = Boolean(swapSourceSlotId && swapSourceSlotId !== slot.id);

                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => onSelectSlot(slot)}
                      className={`group relative flex flex-col rounded-xl bg-white p-2.5 sm:p-3 text-left shadow-[0_8px_22px_rgba(90,64,50,0.09)] ring-1 transition-all duration-200 active:scale-[0.98] ${
                        isSwapSource
                          ? 'ring-2 ring-yimory-coral scale-[0.98]'
                          : isSwapTarget
                            ? 'ring-2 ring-dashed ring-yimory-coral/70 hover:ring-yimory-coral'
                            : upload
                              ? 'ring-[#E5DCD0] hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(90,64,50,0.13)]'
                              : 'ring-dashed ring-yimory-border hover:ring-yimory-coral'
                      }`}
                    >
                      {/* Realistic Matte White Inner Frame Window (4x6 Ratio) */}
                      <div
                        className={`relative w-full overflow-hidden rounded-lg bg-yimory-bg/85 transition-all ${
                          isLandscape ? 'aspect-[3/2] my-auto' : 'aspect-[2/3]'
                        }`}
                      >
                        {upload?.thumb_url ? (
                          <img
                            src={upload.thumb_url}
                            alt={slot.label_display}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-3 text-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-yimory-coral-soft text-yimory-coral transition group-hover:scale-110">
                              <ImagePlus className="h-5 w-5" />
                            </span>
                            <span className="text-xs font-semibold text-yimory-ink">
                              แตะใส่รูปที่ {slot.sort_order + 1}
                            </span>
                            <span className="text-[10px] text-yimory-muted">
                              แนวตั้งหรือแนวนอนก็ได้
                            </span>
                          </div>
                        )}

                        {/* Top-left slot number chip */}
                        <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-yimory-ink shadow-sm backdrop-blur-sm">
                          #{slot.sort_order + 1}
                        </span>

                        {/* Orientation chip if uploaded */}
                        {upload && (
                          <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                            {isLandscape ? 'แนวนอน 6×4' : 'แนวตั้ง 4×6'}
                          </span>
                        )}

                        {/* Warning badges (non-blocking) */}
                        {(isDup || isLowRes) && (
                          <span
                            title={
                              isDup
                                ? 'รูปนี้ซ้ำกับกรอบอื่น'
                                : 'ความละเอียดค่อนข้างต่ำ แนะนำใช้รูปต้นฉบับ'
                            }
                            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-amber-950 shadow-sm"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                          </span>
                        )}

                        {isSwapTarget && (
                          <span className="absolute inset-0 flex items-center justify-center bg-yimory-coral/20">
                            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-yimory-coral shadow">
                              <ArrowLeftRight className="h-3 w-3" />
                              สลับมาที่นี่
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Subtle bottom frame caption */}
                      <div className="mt-2 flex items-center justify-between px-0.5 text-[11px]">
                        <span className="font-semibold text-yimory-brown">
                          {slot.label_display}
                        </span>
                        <span className="text-yimory-muted">
                          {upload ? (readOnly ? 'พร้อมพิมพ์' : 'แตะแก้ไข') : 'ว่าง'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* =====================================================================
          CONTEXTUAL UPSELL CARDS (Odd Nudge | 2→4 Upsell | 4→6 Upsell | 6+ Unlimited)
         ===================================================================== */}

      {/* Odd count nudge (1, 3, 5, 7... photos) */}
      {showOddNudge && (
        <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-r from-amber-50 via-white to-yimory-sun-soft p-4 shadow-soft animate-yimory-pop">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-amber-950">
                ✨ อีกแค่ 1 รูป ก็ครบ {summary.billableFrames} กรอบ ({summary.billablePairs} คู่) พอดีเลยค่ะ!
              </p>
              <p className="mt-0.5 text-xs text-amber-900/80">
                ราคาจำหน่ายเป็นคู่ ({summary.billableFrames} กรอบ ฿{formatBaht(summary.promoPrice)}
                {summary.savings > 0 ? ` • ประหยัด ฿${formatBaht(summary.savings)}` : ''})
                ใส่เพิ่มอีก 1 รูปจะได้ไม่เสียสิทธิ์กรอบที่ {summary.billableFrames} นะคะ
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(batchProgress)}
              onClick={handleTriggerMultiUpload}
              className="btn-primary shrink-0 px-4 py-2.5 text-xs sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              เพิ่มอีก 1 รูปให้ครบคู่
            </button>
          </div>
        </div>
      )}

      {/* UPSELL STAGE 1: Just finished 2 photos (Pair 1) -> Nudge warmly to 4 frames (Pair 2, +90 THB)! */}
      {showPair1To2Upsell && (
        <div className="relative overflow-hidden rounded-3xl border-2 border-yimory-coral/55 bg-gradient-to-br from-yimory-coral-soft/85 via-white to-yimory-sun-soft/70 p-5 shadow-frame animate-yimory-pop">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-yimory-coral px-3 py-1 text-[11px] font-bold text-white shadow-sm">
            <Star className="h-3.5 w-3.5 fill-current" />
            แพ็กเกจยอดนิยม • ลูกค้าส่วนใหญ่เลือก 4 กรอบ
          </div>

          <h3 className="mt-3 text-lg sm:text-xl font-bold leading-snug text-yimory-brown">
            ครบ 2 กรอบแรกแล้ว! เพิ่มอีก 1 คู่เป็น{' '}
            <span className="text-yimory-coral">4 กรอบ</span> จ่ายเพิ่มเพียง{' '}
            <span className="underline decoration-yimory-coral/50 decoration-2 underline-offset-4">
              ฿90
            </span>
          </h3>

          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-yimory-muted">
            จากปกติ <span className="line-through">฿198</span> เหลือเพียง{' '}
            <strong className="text-yimory-ink">฿189</strong>{' '}
            <span className="font-semibold text-emerald-700">(ประหยัดทันที ฿9 • เฉลี่ยกรอบละ 47.25.-)</span>{' '}
            เก็บอีก 2 โมเมนต์น่ารักไว้ตั้งคู่กันหลายมุม ยิ่งวางรวมกันยิ่งสวยอบอุ่นค่ะ 🤍
          </p>

          {/* Inviting Ghost White-Frame Pair Preview */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:max-w-xs">
            {[3, 4].map((num) => (
              <button
                key={num}
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={handleTriggerMultiUpload}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-yimory-coral/45 bg-white/90 py-3.5 text-center transition hover:border-yimory-coral hover:bg-white active:scale-95"
              >
                <Plus className="h-4 w-4 text-yimory-coral" />
                <span className="text-xs font-semibold text-yimory-ink">กรอบที่ {num}</span>
                <span className="text-[10px] text-yimory-coral">+฿45/กรอบ</span>
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={Boolean(batchProgress) || expandingSlots}
              onClick={handleTriggerMultiUpload}
              className="btn-primary flex-1 py-3 text-sm font-semibold"
            >
              <Sparkles className="h-4 w-4" />
              เพิ่มอีก 1 คู่เลย (เลือก 2 รูป • 4 กรอบ ฿189)
            </button>
            <button
              type="button"
              disabled={expandingSlots}
              onClick={() => void handleOpenPairSlots(4)}
              className="btn-secondary py-3 text-xs sm:text-sm"
            >
              เปิดช่อง 3–4 รอไว้ก่อน
            </button>
          </div>
        </div>
      )}

      {/* UPSELL STAGE 2: Just finished 4 photos (Pair 2) -> Irresistible drop to +80 THB for Pair 3 (6 frames)! */}
      {showPair2To3Upsell && (
        <div className="relative overflow-hidden rounded-3xl border-2 border-emerald-400/70 bg-gradient-to-br from-emerald-50/90 via-white to-yimory-coral-soft/65 p-5 shadow-frame animate-yimory-pop">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white">
              🎉 ประหยัดไปแล้ว ฿9
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-yimory-coral px-3 py-1 text-[11px] font-bold text-white shadow-sm">
              <Flame className="h-3.5 w-3.5" />
              คู่ที่ 3 ลดแรงสุด! เหลือคู่ละ +฿80
            </span>
          </div>

          <h3 className="mt-3 text-lg sm:text-xl font-bold leading-snug text-yimory-brown">
            อัปเกรดเป็นแพ็กเกจครอบครัว{' '}
            <span className="text-yimory-coral">6 กรอบ</span> เพิ่มแค่{' '}
            <span className="text-emerald-700 underline decoration-emerald-400 decoration-2 underline-offset-4">
              ฿80 เท่านั้น!
            </span>
          </h3>

          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-yimory-muted">
            จากปกติ <span className="line-through">฿297</span> เหลือเพียง{' '}
            <strong className="text-yimory-ink">฿269</strong>{' '}
            <span className="font-semibold text-emerald-700">
              (ประหยัดรวม ฿28 • คู่เพิ่มตกกรอบละ 40 บาทเท่านั้น!)
            </span>{' '}
            คุ้มมากสำหรับแบ่งให้คุณตาคุณยาย หรือจัดเรียงเต็มมุมโปรดในบ้านค่ะ 🌷
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:max-w-xs">
            {[5, 6].map((num) => (
              <button
                key={num}
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={handleTriggerMultiUpload}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-emerald-400/70 bg-white/90 py-3.5 text-center transition hover:border-emerald-600 hover:bg-white active:scale-95"
              >
                <Plus className="h-4 w-4 text-emerald-700" />
                <span className="text-xs font-semibold text-yimory-ink">กรอบที่ {num}</span>
                <span className="text-[10px] font-bold text-emerald-700">แค่ +฿40/กรอบ!</span>
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={Boolean(batchProgress) || expandingSlots}
              onClick={handleTriggerMultiUpload}
              className="btn-primary flex-1 py-3 text-sm font-semibold"
            >
              <Flame className="h-4 w-4" />
              รับโปรเพิ่มอีก 1 คู่ (+฿80 • รวม 6 กรอบ ฿269)
            </button>
            <button
              type="button"
              disabled={expandingSlots}
              onClick={() => void handleOpenPairSlots(6)}
              className="btn-secondary py-3 text-xs sm:text-sm"
            >
              เปิดช่อง 5–6 รอไว้ก่อน
            </button>
          </div>
        </div>
      )}

      {/* UNLIMITED ADD MORE BAR (6+ photos — keeps expanding forever at +80 THB / pair!) */}
      {showUnlimitedAddMore && (
        <div className="rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50/80 via-white to-yimory-bg p-4 shadow-soft">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-emerald-900">
                🎉 ปลดล็อกเรทสุดคุ้ม +฿80/คู่แล้ว! (ตอนนี้ {summary.billableFrames} กรอบ • ประหยัดรวม ฿{formatBaht(summary.savings)})
              </p>
              <p className="mt-0.5 text-xs text-yimory-muted">
                เพิ่มอีก 1 คู่เป็น {summary.nextFrames} กรอบ เพียง ฿{formatBaht(summary.nextPromoPrice)} (+฿80 • ประหยัดเพิ่มเป็น ฿{formatBaht(summary.nextTotalSavings)}) เพิ่มได้ไม่จำกัดเลยค่ะ
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={Boolean(batchProgress) || expandingSlots}
                onClick={handleTriggerMultiUpload}
                className="btn-primary px-4 py-2.5 text-xs sm:text-sm"
              >
                <Plus className="h-4 w-4" />
                เพิ่มรูปอีก (+฿80/คู่)
              </button>
              <button
                type="button"
                disabled={expandingSlots}
                onClick={() => void handleOpenPairSlots(visibleCount + 2)}
                className="btn-secondary px-3.5 py-2.5 text-xs"
              >
                {expandingSlots ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  '+ เปิดเพิ่ม 2 ช่อง'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Always-available subtle "+ เพิ่มเพิ่มอีก 1 คู่" button when 0 or 1 photo */}
      {!readOnly && uploads.length < 2 && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={Boolean(batchProgress) || expandingSlots}
            onClick={() => void handleOpenPairSlots(visibleCount + 2)}
            className="btn-secondary px-4 py-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5 text-yimory-coral" />
            ต้องการสั่งหลายคู่? เปิดช่องเพิ่มอีก 1 คู่ (4 กรอบ ฿189)
          </button>
        </div>
      )}
    </div>
  );
}
