import { Check, Copy, Download, ImagePlus, Loader2, Stamp, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  createWatermarkedProofBlob,
  renderWatermarkedCanvas,
  type WatermarkLayout,
} from '../lib/imageUtils';

interface AdminWatermarkToolModalProps {
  onClose: () => void;
}

const LAYOUT_OPTIONS: { value: WatermarkLayout; label: string; desc: string }[] = [
  { value: 'center', label: 'ตรากลางภาพ', desc: 'สวยหรู เห็นแบบชัดเจน' },
  { value: 'center_corners', label: 'กลางภาพ + 4 มุม', desc: 'กันแคปตัดขอบ' },
  { value: 'tiled', label: 'ปูลายเต็มภาพ', desc: 'ป้องกันการนำไปพิมพ์ 100%' },
];

export function AdminWatermarkToolModal({ onClose }: AdminWatermarkToolModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  const [layout, setLayout] = useState<WatermarkLayout>('center');
  const [opacityPct, setOpacityPct] = useState(42);
  const [scalePct, setScalePct] = useState(62);
  const [limitSizeForChat, setLimitSizeForChat] = useState(true);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeFile = files[activeIndex] ?? null;

  // สร้างพรีวิวใหม่ทุกครั้งที่เปลี่ยนรูปหรือปรับค่าลายน้ำ
  useEffect(() => {
    if (!activeFile) {
      setPreviewUrl(null);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;
    setRendering(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const canvas = await renderWatermarkedCanvas(activeFile, {
          layout,
          opacity: opacityPct / 100,
          scale: scalePct / 100,
          maxDim: 1100, // พรีวิวไว ๆ บนหน้าจอ
        });
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85),
        );
        if (!cancelled && blob) {
          createdObjectUrl = URL.createObjectURL(blob);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return createdObjectUrl;
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างพรีวิวลายน้ำได้');
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (createdObjectUrl) {
        // จะถูก revoke เมื่อถูกแทนที่หรือ unmount
      }
    };
  }, [activeFile, layout, opacityPct, scalePct]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, []);

  const handleSelectFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added = Array.from(fileList);
    setFiles((prev) => {
      const next = [...prev, ...added];
      if (prev.length === 0) setActiveIndex(0);
      return next;
    });
    if (inputRef.current) inputRef.current.value = '';
  };

  const getDownloadFilename = (file: File) => {
    const base = file.name.replace(/\.[^.]+$/, '');
    return `${base}_yimory_preview.jpg`;
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDownloadOne = async (file: File) => {
    setExporting(true);
    setError(null);
    try {
      const { blob } = await createWatermarkedProofBlob(file, {
        layout,
        opacity: opacityPct / 100,
        scale: scalePct / 100,
        maxDim: limitSizeForChat ? 1600 : null,
      });
      triggerDownload(blob, getDownloadFilename(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ดาวน์โหลดไม่สำเร็จ');
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadAll = async () => {
    setExporting(true);
    setError(null);
    try {
      for (const file of files) {
        const { blob } = await createWatermarkedProofBlob(file, {
          layout,
          opacity: opacityPct / 100,
          scale: scalePct / 100,
          maxDim: limitSizeForChat ? 1600 : null,
        });
        triggerDownload(blob, getDownloadFilename(file));
        await new Promise((r) => setTimeout(r, 250));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ดาวน์โหลดบางไฟล์ไม่สำเร็จ');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyActiveImage = async () => {
    if (!activeFile) return;
    setExporting(true);
    setError(null);
    try {
      const canvas = await renderWatermarkedCanvas(activeFile, {
        layout,
        opacity: opacityPct / 100,
        scale: scalePct / 100,
        maxDim: limitSizeForChat ? 1600 : null,
      });
      // Clipboard API รองรับ image/png เป็นมาตรฐาน
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (!pngBlob) throw new Error('ไม่สามารถเตรียมภาพสำหรับคัดลอกได้');
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        throw new Error('เบราว์เซอร์นี้ไม่รองรับการคัดลอกภาพโดยตรง กรุณากดปุ่มดาวน์โหลดแทน');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      setCopiedImage(true);
      setTimeout(() => setCopiedImage(false), 2500);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถคัดลอกภาพลงคลิปบอร์ดได้ กรุณากดดาวน์โหลดแทน',
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/45 p-3 backdrop-blur-[2px] sm:p-4"
      onClick={exporting ? undefined : onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-yimory-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Stamp className="h-5 w-5 text-yimory-coral" />
            <div>
              <h2 className="text-lg font-semibold text-yimory-ink">
                ติดลายน้ำ YIMORY (Preview Only)
              </h2>
              <p className="text-xs sm:text-sm text-yimory-muted">
                ติดลายน้ำในเครื่องทันทีไม่ต้องเข้าเว็บนอก คัดลอกวางส่งแชทลูกค้าได้เลย
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="rounded-full p-1.5 text-yimory-muted hover:bg-yimory-sand"
            aria-label="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
          {/* Left: Preview Area */}
          <div className="flex flex-col gap-3 lg:col-span-7">
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
              className="hidden"
              onChange={(e) => handleSelectFiles(e.target.files)}
            />

            {!activeFile ? (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-yimory-border bg-yimory-bg/70 p-6 text-center transition hover:border-yimory-coral hover:bg-yimory-coral-soft/25 active:scale-[0.99]"
              >
                <img
                  src="/watermark-yimory.png"
                  alt="YIMORY Watermark"
                  className="h-24 w-auto opacity-65"
                />
                <div>
                  <p className="text-base font-semibold text-yimory-ink">
                    คลิกเลือกรูปแบบงานที่ต้องการติดลายน้ำ
                  </p>
                  <p className="mt-1 text-xs sm:text-sm text-yimory-muted">
                    เลือกได้ทีละหลายรูป • รองรับ JPG, PNG, WebP, HEIC
                  </p>
                </div>
              </button>
            ) : (
              <>
                <div className="relative flex min-h-[300px] items-center justify-center overflow-hidden rounded-2xl border border-yimory-border bg-yimory-sand/40 p-3">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt="Watermarked Preview"
                      className="max-h-[420px] w-auto rounded-lg object-contain shadow-sm"
                    />
                  ) : null}
                  {rendering && (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
                      <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-medium shadow">
                        <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
                        กำลังประมวลผลลายน้ำ...
                      </span>
                    </div>
                  )}
                </div>

                {/* File Strip (กรณีเลือกหลายรูป) */}
                <div className="flex flex-wrap items-center gap-2">
                  {files.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                        idx === activeIndex
                          ? 'border-yimory-coral bg-yimory-coral-soft text-yimory-coral'
                          : 'border-yimory-border bg-white text-yimory-ink'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveIndex(idx)}
                        className="max-w-[140px] truncate"
                      >
                        {f.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFiles((prev) => prev.filter((_, i) => i !== idx));
                          setActiveIndex((cur) => Math.max(0, cur >= idx ? cur - 1 : cur));
                        }}
                        className="text-yimory-muted hover:text-rose-600"
                        aria-label="ลบไฟล์นี้"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-yimory-border bg-yimory-bg px-3 py-1 text-xs font-medium text-yimory-ink hover:border-yimory-coral"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    เพิ่มรูป
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Right: Controls */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-5">
            <div className="space-y-4">
              {/* Layout selector */}
              <div>
                <label className="mb-2 block text-sm font-semibold text-yimory-ink">
                  รูปแบบการจัดวางลายน้ำ
                </label>
                <div className="space-y-2">
                  {LAYOUT_OPTIONS.map((opt) => {
                    const active = layout === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setLayout(opt.value)}
                        className={`flex w-full items-center justify-between rounded-2xl border-2 px-3.5 py-2.5 text-left transition active:scale-[0.98] ${
                          active
                            ? 'border-yimory-coral bg-yimory-coral-soft/50'
                            : 'border-yimory-border bg-white hover:bg-yimory-bg'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-semibold text-yimory-ink">{opt.label}</p>
                          <p className="text-xs text-yimory-muted">{opt.desc}</p>
                        </div>
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                            active
                              ? 'border-yimory-coral bg-yimory-coral text-white'
                              : 'border-yimory-border'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Opacity slider */}
              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <label className="font-semibold text-yimory-ink">ความเข้มลายน้ำ</label>
                  <span className="font-medium text-yimory-coral">{opacityPct}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={85}
                  value={opacityPct}
                  onChange={(e) => setOpacityPct(Number(e.target.value))}
                  className="w-full accent-yimory-coral"
                />
              </div>

              {/* Scale slider */}
              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <label className="font-semibold text-yimory-ink">ขนาดลายน้ำ</label>
                  <span className="font-medium text-yimory-coral">{scalePct}%</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={90}
                  value={scalePct}
                  onChange={(e) => setScalePct(Number(e.target.value))}
                  className="w-full accent-yimory-coral"
                />
              </div>

              {/* Resolution toggle */}
              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-yimory-border bg-yimory-bg/70 px-3.5 py-2.5 text-xs sm:text-sm text-yimory-ink">
                <input
                  type="checkbox"
                  checked={limitSizeForChat}
                  onChange={(e) => setLimitSizeForChat(e.target.checked)}
                  className="h-4 w-4 rounded accent-yimory-coral"
                />
                <span>ย่อภาพไม่เกิน 1600px (เหมาะสำหรับส่งแชท & กันนำไปพิมพ์)</span>
              </label>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                  {error}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="space-y-2.5 border-t border-yimory-border pt-4">
              <button
                type="button"
                disabled={!activeFile || exporting}
                onClick={() => void handleCopyActiveImage()}
                className="btn-primary w-full py-3 text-sm sm:text-base"
              >
                {copiedImage ? (
                  <>
                    <Check className="h-4 w-4" />
                    คัดลอกภาพแล้ว! กด Ctrl+V วางในแชทได้เลย
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    คัดลอกภาพ (วางส่งแชททันที)
                  </>
                )}
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!activeFile || exporting}
                  onClick={() => activeFile && void handleDownloadOne(activeFile)}
                  className="btn-secondary flex-1 py-2.5 text-sm"
                >
                  {exporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  ดาวน์โหลดรูปนี้
                </button>
                {files.length > 1 && (
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => void handleDownloadAll()}
                    className="btn-secondary flex-1 py-2.5 text-sm"
                  >
                    <Download className="h-4 w-4" />
                    โหลดทั้งหมด ({files.length})
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
