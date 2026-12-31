import {
  AlertTriangle,
  ArrowLeftRight,
  ImagePlus,
  Loader2,
  PencilLine,
  Trash2,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  confirmSlotUpload,
  deleteSlotUpload,
  requestUploadPresignedUrls,
} from '../lib/api';
import {
  LOW_RES_THRESHOLD_PX,
  processImageForUpload,
  uploadBlobToPresignedUrl,
} from '../lib/imageUtils';
import { isCenterHeroSlot } from '../lib/slotLabels';
import type { OrderUpload, ProductSlot } from '../types/domain';

interface UploadModalProps {
  orderCode: string;
  token: string;
  slot: ProductSlot;
  currentUpload?: OrderUpload;
  customLabel?: string;
  allowEditLabel?: boolean;
  isDuplicate: boolean;
  readOnly: boolean;
  canSwap: boolean;
  onClose: () => void;
  onUploaded: (upload: OrderUpload) => void;
  onDeleted: (slotId: string) => void;
  onStartSwap: (slotId: string) => void;
  onChangeLabel?: (nextLabel: string) => void;
}

export function UploadModal({
  orderCode,
  token,
  slot,
  currentUpload,
  customLabel,
  allowEditLabel = false,
  isDuplicate,
  readOnly,
  canSwap,
  onClose,
  onUploaded,
  onDeleted,
  onStartSwap,
  onChangeLabel,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busyStage, setBusyStage] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isLowRes = Boolean(
    currentUpload &&
      ((currentUpload.width && currentUpload.width < LOW_RES_THRESHOLD_PX) ||
        (currentUpload.height && currentUpload.height < LOW_RES_THRESHOLD_PX)),
  );

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProgress(0);

    try {
      setBusyStage('กำลังเตรียมรูปภาพ...');
      const processed = await processImageForUpload(file, (stage) => {
        if (stage === 'converting') setBusyStage('กำลังแปลงไฟล์ HEIC เป็น JPEG...');
        if (stage === 'hashing') setBusyStage('กำลังตรวจสอบไฟล์...');
        if (stage === 'thumbnail') setBusyStage('กำลังสร้างภาพตัวอย่าง...');
      });

      setBusyStage('กำลังเชื่อมต่อพื้นที่จัดเก็บ...');
      const presigned = await requestUploadPresignedUrls(orderCode, token, {
        slotId: slot.id,
        mimeType: processed.originalMimeType,
        fileSizeBytes: processed.originalBlob.size,
        thumbMimeType: processed.thumbMimeType,
        thumbSizeBytes: processed.thumbBlob.size,
      });

      setBusyStage('กำลังอัปโหลดรูปความละเอียดเต็ม...');
      await Promise.all([
        uploadBlobToPresignedUrl(
          presigned.originalUploadUrl,
          processed.originalBlob,
          processed.originalMimeType,
          (pct) => setProgress(pct),
        ),
        uploadBlobToPresignedUrl(
          presigned.thumbUploadUrl,
          processed.thumbBlob,
          processed.thumbMimeType,
        ),
      ]);

      setBusyStage('กำลังยืนยันไฟล์กับระบบ...');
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

      onUploaded(upload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setBusyStage(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleDelete = async () => {
    if (!currentUpload) return;
    setError(null);
    setDeleting(true);
    try {
      await deleteSlotUpload(orderCode, token, slot.id);
      onDeleted(slot.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลบรูปไม่สำเร็จ');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-yimory-ink/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={busyStage ? undefined : onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-yimory-muted">
              ช่องที่ {String(slot.sort_order + 1).padStart(2, '0')}
              {slot.is_required ? ' • จำเป็น' : ' • ไม่บังคับ'}
            </p>
            <h3 className="text-xl font-semibold text-yimory-ink">
              {customLabel?.trim() || slot.label_display}
            </h3>
            {slot.guide_text && (
              <p className="mt-1 text-sm leading-relaxed text-yimory-muted">{slot.guide_text}</p>
            )}
          </div>
          <button
            type="button"
            disabled={Boolean(busyStage)}
            onClick={onClose}
            className="rounded-full p-1.5 text-yimory-muted transition hover:bg-yimory-sand hover:text-yimory-ink disabled:opacity-40"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Editable Month / Caption Label per Slot (สำหรับกรอบ 12 เดือน — เปลี่ยนเช่น 2 months -> 14 months) */}
        {allowEditLabel && !readOnly && !isCenterHeroSlot(slot) && onChangeLabel && (
          <div className="mb-4 rounded-2xl border border-yimory-border bg-yimory-bg/75 p-3">
            <label
              htmlFor="modal-slot-label-input"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-yimory-brown"
            >
              <PencilLine className="h-3.5 w-3.5 text-yimory-coral" />
              ข้อความป้ายใต้รูปช่องนี้ (แก้ไขได้ เช่น 14 months / 1 ขวบ 2 ด.)
            </label>
            <input
              id="modal-slot-label-input"
              type="text"
              maxLength={24}
              value={customLabel ?? ''}
              onChange={(e) => onChangeLabel(e.target.value)}
              placeholder={slot.label_display}
              className="input-minimal bg-white py-2 text-sm"
            />
          </div>
        )}

        {/* Preview รูปเดิม (ถ้ามี) */}
        {currentUpload?.thumb_url && (
          <div className="mb-4 overflow-hidden rounded-2xl border border-yimory-border bg-yimory-bg">
            <div className="flex max-h-64 items-center justify-center overflow-hidden bg-yimory-sand/40">
              <img
                src={currentUpload.thumb_url}
                alt={slot.label_display}
                className="max-h-64 w-auto object-contain"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs text-yimory-muted">
              <span className="truncate">{currentUpload.original_filename || currentUpload.renamed_filename}</span>
              <span>
                {currentUpload.width && currentUpload.height
                  ? `${currentUpload.width}×${currentUpload.height}px`
                  : ''}
                {currentUpload.file_size_bytes
                  ? ` • ${(currentUpload.file_size_bytes / (1024 * 1024)).toFixed(2)} MB`
                  : ''}
              </span>
            </div>
          </div>
        )}

        {/* Warnings สีเหลือง (ไม่บล็อก) */}
        {(isLowRes || isDuplicate) && (
          <div className="mb-4 space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {isLowRes && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  ภาพนี้มีความละเอียดค่อนข้างต่ำ ({currentUpload?.width}×{currentUpload?.height}px)
                  แนะนำให้ใช้ภาพต้นฉบับที่กว้าง/สูงอย่างน้อย 800px เพื่อความคมชัดเวลาพิมพ์
                  (ยังสามารถใช้ภาพนี้ต่อได้)
                </span>
              </div>
            )}
            {isDuplicate && (
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>ภาพนี้ซ้ำกับช่องอื่นในออเดอร์เดียวกัน กรุณาตรวจสอบว่าตั้งใจใช้รูปซ้ำหรือไม่</span>
              </div>
            )}
          </div>
        )}

        {/* Upload Progress */}
        {busyStage && (
          <div className="mb-4 rounded-2xl border border-yimory-border bg-yimory-bg p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs text-yimory-ink">
              <span className="inline-flex items-center gap-2 font-medium">
                <img
                  src="/logo-icon.png"
                  alt=""
                  className="h-5 w-5 object-contain animate-yimory-float"
                />
                {busyStage}
              </span>
              {progress > 0 && <span>{progress}%</span>}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-yimory-sand">
              <div
                className="h-full rounded-full bg-gradient-to-r from-yimory-coral to-yimory-sun transition-all duration-200"
                style={{ width: `${Math.max(progress, 12)}%` }}
              />
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {error}
          </div>
        )}

        {/* Actions */}
        {!readOnly ? (
          <div className="space-y-2.5">
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={Boolean(busyStage) || deleting}
              onClick={() => inputRef.current?.click()}
              className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1E7E52] px-6 py-3.5 text-base font-bold text-white shadow-[0_8px_20px_rgba(30,126,82,0.3)] transition-all duration-200 hover:bg-[#176441] active:scale-[0.98] disabled:opacity-50"
            >
              <ImagePlus className="h-5 w-5" />
              {currentUpload ? 'เปลี่ยนรูปใหม่' : 'เลือกรูปจากเครื่อง'}
            </button>

            <p className="text-center text-xs sm:text-sm text-yimory-muted">
              รองรับ .jpg, .png, .webp, .heic (ไม่เกิน 15 MB ต่อรูป)
            </p>

            {currentUpload && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {canSwap && (
                  <button
                    type="button"
                    disabled={Boolean(busyStage) || deleting}
                    onClick={() => {
                      onStartSwap(slot.id);
                      onClose();
                    }}
                    className="btn-secondary w-full py-2.5 text-sm"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                    สลับกับช่องอื่น
                  </button>
                )}
                <button
                  type="button"
                  disabled={Boolean(busyStage) || deleting}
                  onClick={handleDelete}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-full border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-sm font-medium text-rose-700 transition hover:bg-rose-100 active:scale-[0.96] disabled:opacity-50 ${
                    canSwap ? '' : 'col-span-2'
                  }`}
                >
                  {deleting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  ลบรูปช่องนี้
                </button>
              </div>
            )}
          </div>
        ) : (
          <p className="text-center text-xs text-yimory-muted">
            ออเดอร์นี้ยืนยันส่งรูปแล้ว หากต้องการแก้ไขกรุณาแจ้งแอดมินผ่านแชท
          </p>
        )}
      </div>
    </div>
  );
}
