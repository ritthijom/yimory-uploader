import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudOff,
  ImagePlus,
  Loader2,
  MapPin,
  Maximize2,
  Palette,
  Pencil,
  RefreshCw,
  Send,
  SmilePlus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  confirmSlotUpload,
  deleteSlotUpload,
  requestUploadPresignedUrls,
} from '../lib/api';
import {
  CLOCK_BG_PRESETS,
  resolveClockLayerColors,
  SOFT_PASTEL_SWATCHES,
} from '../lib/clockPalettes';
import {
  LOW_RES_THRESHOLD_PX,
  processImageForUpload,
  uploadBlobToPresignedUrl,
} from '../lib/imageUtils';
import { resolveProductBasePrice } from '../lib/pairPricing';
import { resolveProductFeatures } from '../lib/productFeatures';
import {
  getModifiedSlotLabels,
  getResolvedSlotLabel,
  isCenterHeroSlot,
} from '../lib/slotLabels';
import type {
  OrderUpload,
  Product,
  ProductField,
  ProductSlot,
  VariantOption,
} from '../types/domain';
import { SlotGrid, type SlotUploadStateInfo } from './SlotGrid';
import { SlotLabelEditor } from './SlotLabelEditor';
import { SymbolPickerTray } from './SymbolPickerTray';
import { CalendarDatePicker } from './ui/calendar-picker';

export type FirstYearStep = 1 | 2 | 3 | 4;

const DEFAULT_BG_TONE_OPTIONS: { value: string; label: string; hex: string }[] = [
  { value: 'warm_white', label: 'ขาว', hex: '#FDFCFA' },
  { value: 'soft_beige', label: 'ครีม', hex: '#F6EFE6' },
  { value: 'blush_pink', label: 'ชมพูอ่อน', hex: '#FCF0F0' },
  { value: 'baby_blue', label: 'ฟ้าอ่อน', hex: '#EEF5FA' },
  { value: 'sage_mint', label: 'เขียวมิ้นต์', hex: '#EFF6F0' },
  { value: 'soft_lavender', label: 'ม่วงลาเวนเดอร์', hex: '#F5F1FA' },
];

const FRAME_SWATCH_MAP: Record<string, string> = {
  white: 'linear-gradient(135deg, #FFFFFF 0%, #F4F1EC 100%)',
  natural_wood: 'linear-gradient(135deg, #DFC5A4 0%, #C6A378 100%)',
  warm_white: '#FDFCFA',
  soft_beige: '#F6EFE6',
  blush_pink: '#FCF0F0',
  baby_blue: '#EEF5FA',
  sage_mint: '#EFF6F0',
  soft_lavender: '#F5F1FA',
};

function splitLabelAndHint(label: string): { main: string; hint: string | null } {
  const match = label.match(/^(.+?)\s*\((.+)\)$/);
  if (!match) return { main: label, hint: null };
  return { main: match[1].trim(), hint: match[2].trim() };
}

function validateThaiPhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'กรุณากรอกเบอร์โทรศัพท์ผู้รับ';
  const digits = trimmed.replace(/\D/g, '');
  // Normalize +66 prefix if pasted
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

interface PendingTwelveChoice {
  files: File[];
}

interface PendingOverSelect {
  files: File[];
  emptySlots: ProductSlot[];
}

interface FailedUploadItem {
  slot: ProductSlot;
  file: File;
  error: string;
}

interface FirstYear12mWizardProps {
  orderCode: string;
  token: string;
  product: Product;
  slots: ProductSlot[];
  fields: ProductField[];
  uploads: OrderUpload[];
  uploadsBySlotId: Map<string, OrderUpload>;
  duplicateHashes: Set<string>;
  selectedVariant: Record<string, string>;
  fieldValues: Record<string, string>;
  readOnly: boolean;
  saveState: 'idle' | 'saving' | 'saved' | 'error';
  swapSourceSlotId: string | null;
  swapping: boolean;
  submitting: boolean;
  submitError: string | null;
  onRetrySave: () => void;
  onRefreshOrder?: () => Promise<void>;
  onSelectSlot: (slot: ProductSlot) => void;
  onCancelSwap: () => void;
  onChangeVariant: (key: string, value: string) => void;
  onChangeVariantsBatch?: (updates: Record<string, string>) => void;
  onChangeField: (key: string, value: string) => void;
  onChangeFieldsBatch: (updates: Record<string, string>) => void;
  onBatchUploaded: (newUploads: OrderUpload[]) => void;
  onClearedAllUploads: () => void;
  onConfirmSubmit: (allowIncomplete: boolean) => void;
  /** Preview-sandbox-only upload/delete override (never passed on real /u orders) */
  demoUploadFile?: (slot: ProductSlot, file: File) => Promise<OrderUpload>;
  demoClearAll?: () => Promise<void>;
  /** When embedded inside a multi-item bundle, hide per-item shipping/submit steps and return to bundle hub */
  bundleItemMode?: {
    itemIndex: number;
    totalItems: number;
    onFinishItem: () => void;
  };
}

export function FirstYear12mWizard({
  orderCode,
  token,
  product,
  slots,
  fields,
  uploads,
  uploadsBySlotId,
  duplicateHashes,
  selectedVariant,
  fieldValues,
  readOnly,
  saveState,
  swapSourceSlotId,
  swapping,
  submitting,
  submitError,
  onRetrySave,
  onRefreshOrder,
  onSelectSlot,
  onCancelSwap,
  onChangeVariant,
  onChangeVariantsBatch,
  onChangeField,
  onChangeFieldsBatch,
  onBatchUploaded,
  onClearedAllUploads,
  onConfirmSubmit,
  demoUploadFile,
  demoClearAll,
  bundleItemMode,
}: FirstYear12mWizardProps) {
  const [step, setStep] = useState<FirstYearStep>(
    readOnly && !bundleItemMode ? 4 : 1,
  );
  const [returnedFromReview, setReturnedFromReview] = useState(false);

  // Batch upload & per-slot status tracking
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [slotUploadStatus, setSlotUploadStatus] = useState<Record<string, SlotUploadStateInfo>>({});
  const [failedItems, setFailedItems] = useState<FailedUploadItem[]>([]);
  const [placementNotice, setPlacementNotice] = useState<string | null>(null);
  const [pendingTwelveChoice, setPendingTwelveChoice] = useState<PendingTwelveChoice | null>(null);
  const [pendingOverSelect, setPendingOverSelect] = useState<PendingOverSelect | null>(null);

  // Clear-all confirmation
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  // Preview expand modal
  const [showZoomModal, setShowZoomModal] = useState(false);

  // Step 2 UI states
  const [showExtraDetails, setShowExtraDetails] = useState(false);
  const [openEmojiTrayKey, setOpenEmojiTrayKey] = useState<string | null>(null);
  const [overrideLocked, setOverrideLocked] = useState(false);
  const [clockBgTab, setClockBgTab] = useState<'presets' | 'custom'>(() =>
    selectedVariant?.bg_tone === 'custom_2layer' ? 'custom' : 'presets',
  );

  const isClockRing = product.layout_type === 'clock_ring';
  const isGridRing = product.layout_type === 'grid_ring';
  const isSingleSlotProduct = slots.length <= 1;
  const resolvedClockColors = resolveClockLayerColors(selectedVariant);
  const features = useMemo(
    () => resolveProductFeatures(product, fields),
    [product, fields],
  );

  const applyVariantUpdates = (updates: Record<string, string>) => {
    if (onChangeVariantsBatch) {
      onChangeVariantsBatch(updates);
    } else {
      for (const [k, v] of Object.entries(updates)) {
        onChangeVariant(k, v);
      }
    }
  };

  // Validation states
  const [step2Error, setStep2Error] = useState<string | null>(null);
  const [shippingErrors, setShippingErrors] = useState<{
    shipping_name?: string;
    shipping_phone?: string;
    shipping_address?: string;
  }>({});
  const [incompleteConfirmOpen, setIncompleteConfirmOpen] = useState(false);
  const [refreshingBeforeRetry, setRefreshingBeforeRetry] = useState(false);

  // Network indicator
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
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

  // Structured slots: 1 Center Hero + 12 Months sorted by sort_order
  const { heroSlot, monthSlots, heroFirstSlots, monthsFirstSlots } = useMemo(() => {
    const hero = slots.find((s) => isCenterHeroSlot(s)) ?? null;
    const months = [...slots]
      .filter((s) => !isCenterHeroSlot(s))
      .sort((a, b) => a.sort_order - b.sort_order);
    return {
      heroSlot: hero,
      monthSlots: months,
      heroFirstSlots: hero ? [hero, ...months] : months,
      monthsFirstSlots: hero ? [...months, hero] : months,
    };
  }, [slots]);

  const totalSlotCount = slots.length || 13;
  const savedUploadCount = uploads.length;
  const uploadingCount = Object.values(slotUploadStatus).filter(
    (s) => s.status === 'uploading',
  ).length;
  const selectedTotalCount = Math.min(totalSlotCount, savedUploadCount + uploadingCount);

  const missingSlots = useMemo(
    () => heroFirstSlots.filter((s) => !uploadsBySlotId.has(s.id)),
    [heroFirstSlots, uploadsBySlotId],
  );

  const lowResCount = useMemo(
    () =>
      uploads.filter(
        (u) =>
          (u.width && u.width < LOW_RES_THRESHOLD_PX) ||
          (u.height && u.height < LOW_RES_THRESHOLD_PX),
      ).length,
    [uploads],
  );

  // Field categorization for Step 2
  const headerFieldKey = product.layout_config?.centerHeaderField;
  const decorationFieldKey = product.layout_config?.centerHeaderDecorationField ?? 'name_decoration';
  const footerTitleKey = product.layout_config?.centerFooterTitleField ?? 'header_title';
  const footerDateKey = product.layout_config?.centerFooterDateField ?? 'milestone_date';

  const primaryNameField = useMemo(() => {
    if (headerFieldKey) {
      const matched = fields.find((f) => f.field_key === headerFieldKey);
      if (matched) return matched;
    }
    return (
      fields.find((f) => f.input_type === 'text' && f.field_key.includes('name')) ??
      fields.find((f) => f.input_type === 'text') ??
      null
    );
  }, [fields, headerFieldKey]);

  const bgToneField = useMemo(
    () => fields.find((f) => f.field_key === 'bg_tone') ?? null,
    [fields],
  );

  const extraFields = useMemo(
    () =>
      fields.filter((f) => {
        if (f.field_key === primaryNameField?.field_key || f.field_key === 'bg_tone') return false;
        if (f.field_key === decorationFieldKey && !features.allowDecoration) return false;
        if (
          (f.field_key === footerDateKey || f.field_key.includes('date')) &&
          !features.allowDateField
        ) {
          return false;
        }
        if (f.field_key === 'customer_note' && !features.allowCustomerNote) return false;
        return true;
      }),
    [fields, primaryNameField, decorationFieldKey, footerDateKey, features],
  );

  // When Admin enabled allowText on a product with no text field in DB (e.g. รูปวาด+กรอบ 4x6),
  // expose an optional "ข้อความบนรูป / กรอบ (ไม่บังคับ)" saved in field_values.frame_caption
  const useFallbackCaptionText = features.allowText && !primaryNameField;

  // Variants categorization for Step 2
  const variants = product.variants ?? [];
  const lockedKeySet = useMemo(() => {
    if (overrideLocked) return new Set<string>();
    if (selectedVariant?._locked_keys) {
      return new Set(
        selectedVariant._locked_keys
          .split(',')
          .map((k) => k.trim())
          .filter(Boolean),
      );
    }
    if (selectedVariant?._locked_by_admin === 'true') {
      return new Set(variants.map((v) => v.key));
    }
    return new Set<string>();
  }, [overrideLocked, selectedVariant, variants]);

  const frameColorVariant = variants.find((v) => v.key === 'frame_color') ?? null;
  const bgToneVariant = variants.find((v) => v.key === 'bg_tone') ?? null;
  const otherVariants = variants.filter(
    (v) => v.key !== 'frame_color' && v.key !== 'bg_tone',
  );

  // Live price calculation (strictly from real product basePrice + real variant priceDelta)
  const priceBreakdown = useMemo(() => {
    const base = resolveProductBasePrice(product);
    let delta = 0;
    const deltaItems: { label: string; amount: number }[] = [];
    for (const v of variants) {
      const val = selectedVariant[v.key] ?? v.default;
      const opt = v.options.find((o) => o.value === val);
      if (opt && typeof opt.priceDelta === 'number' && opt.priceDelta !== 0) {
        delta += opt.priceDelta;
        deltaItems.push({ label: `${v.label}: ${opt.label}`, amount: opt.priceDelta });
      }
    }
    return { base, delta, total: base + delta, deltaItems };
  }, [product, variants, selectedVariant]);

  const currentBgToneKey = selectedVariant?.bg_tone || fieldValues?.bg_tone || 'warm_white';
  const currentBgToneLabel = useMemo(() => {
    if (isClockRing) {
      return resolvedClockColors.presetName ?? 'สีที่เลือกเอง 2 ชั้น';
    }
    if (bgToneVariant) {
      const opt = bgToneVariant.options.find((o) => o.value === currentBgToneKey);
      return opt?.label ?? currentBgToneKey;
    }
    if (bgToneField?.options) {
      const opt = bgToneField.options.find((o) => o.value === currentBgToneKey);
      if (opt) return opt.label;
    }
    const found = DEFAULT_BG_TONE_OPTIONS.find((o) => o.value === currentBgToneKey);
    return found?.label ?? 'ขาว';
  }, [isClockRing, resolvedClockColors, bgToneVariant, bgToneField, currentBgToneKey]);

  // Step completion indicators
  const isStep1Done = savedUploadCount >= totalSlotCount && totalSlotCount > 0;
  const isStep2Done = useMemo(() => {
    return fields
      .filter((f) => f.is_required)
      .every((f) => Boolean((fieldValues[f.field_key] ?? '').trim()));
  }, [fields, fieldValues]);
  const isStep3Done = useMemo(() => {
    return (
      Boolean((fieldValues.shipping_name ?? '').trim()) &&
      !validateThaiPhone(fieldValues.shipping_phone ?? '') &&
      !validateThaiAddress(fieldValues.shipping_address ?? '')
    );
  }, [fieldValues]);

  const goToStep = (next: FirstYearStep, fromReview = false) => {
    setReturnedFromReview(fromReview);
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // =========================================================================
  // Upload Engine (Sequential with per-slot status + safe retry)
  // =========================================================================
  const uploadSingleToSlot = async (slot: ProductSlot, file: File): Promise<OrderUpload> => {
    setSlotUploadStatus((prev) => ({
      ...prev,
      [slot.id]: { status: 'uploading', progress: 10 },
    }));

    if (demoUploadFile) {
      const demoResult = await demoUploadFile(slot, file);
      setSlotUploadStatus((prev) => ({
        ...prev,
        [slot.id]: { status: 'saved', progress: 100 },
      }));
      return demoResult;
    }

    const processed = await processImageForUpload(file);
    setSlotUploadStatus((prev) => ({
      ...prev,
      [slot.id]: { status: 'uploading', progress: 35 },
    }));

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
        (pct) => {
          setSlotUploadStatus((prev) => ({
            ...prev,
            [slot.id]: { status: 'uploading', progress: Math.max(35, Math.min(92, pct)) },
          }));
        },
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

    setSlotUploadStatus((prev) => ({
      ...prev,
      [slot.id]: { status: 'saved', progress: 100 },
    }));
    return upload;
  };

  const runBatchUpload = async (pairs: { slot: ProductSlot; file: File }[], noticeText?: string) => {
    if (pairs.length === 0) return;
    setBatchProgress({ done: 0, total: pairs.length, label: 'กำลังเตรียมรูปภาพ...' });
    const succeeded: OrderUpload[] = [];
    const newlyFailed: FailedUploadItem[] = [];

    for (let i = 0; i < pairs.length; i++) {
      const { slot, file } = pairs[i];
      const slotLabel = getResolvedSlotLabel(slot, fieldValues);
      setBatchProgress({
        done: i,
        total: pairs.length,
        label: `กำลังส่งรูปที่ ${i + 1}/${pairs.length} (${slotLabel})...`,
      });
      try {
        const uploaded = await uploadSingleToSlot(slot, file);
        succeeded.push(uploaded);
        // Push immediately per file so progress is visible even if a later file fails
        onBatchUploaded([uploaded]);
        setFailedItems((prev) => prev.filter((f) => f.slot.id !== slot.id));
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'เปิดไฟล์หรืออัปโหลดไม่สำเร็จ กรุณาลองใหม่หรือเปลี่ยนรูป';
        setSlotUploadStatus((prev) => ({
          ...prev,
          [slot.id]: { status: 'error', error: msg },
        }));
        newlyFailed.push({ slot, file, error: msg });
      }
    }

    if (newlyFailed.length > 0) {
      setFailedItems((prev) => {
        const map = new Map(prev.map((x) => [x.slot.id, x]));
        for (const item of newlyFailed) map.set(item.slot.id, item);
        return Array.from(map.values());
      });
    }

    setBatchProgress(null);
    if (succeeded.length > 0 && noticeText) {
      setPlacementNotice(noticeText);
    }
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    if (multiInputRef.current) multiInputRef.current.value = '';

    const heroIsEmpty = Boolean(heroSlot && !uploadsBySlotId.has(heroSlot.id));
    const emptyMonths = monthSlots.filter((s) => !uploadsBySlotId.has(s.id));
    const allEmptyHeroFirst = heroFirstSlots.filter((s) => !uploadsBySlotId.has(s.id));
    const allEmptyMonthsFirst = monthsFirstSlots.filter((s) => !uploadsBySlotId.has(s.id));

    // Rule 1: Over-selection Guard (selected > remaining empty slots)
    if (files.length > allEmptyHeroFirst.length) {
      setPendingOverSelect({
        files,
        emptySlots: uploads.length === 0 ? allEmptyHeroFirst : allEmptyMonthsFirst,
      });
      return;
    }

    // Rule 2: Exactly 13 files when empty -> 1st = hero, 2..13 = months 1..12
    if (uploads.length === 0 && files.length === totalSlotCount && heroSlot) {
      const pairs = heroFirstSlots.map((slot, i) => ({ slot, file: files[i] }));
      void runBatchUpload(
        pairs,
        'วางรูปหลัก + เดือนที่ 1–12 ครบแล้วค่ะ ลำดับไฟล์จากมือถืออาจต่างจากลำดับที่แตะ กรุณาตรวจเช็กแต่ละเดือน (แตะที่รูปเพื่อสลับตำแหน่งได้เลยค่ะ)',
      );
      return;
    }

    // Rule 3: Exactly 12 files when Center Hero is empty and all 12 months are empty -> ASK!
    if (heroIsEmpty && files.length === 12 && emptyMonths.length === 12) {
      setPendingTwelveChoice({ files });
      return;
    }

    // Rule 4: Partial selection -> fill remaining empty slots in sequence (never overwrite existing!)
    const targetOrder = allEmptyMonthsFirst;
    const targetSlice = targetOrder.slice(0, files.length);
    const firstLabel = getResolvedSlotLabel(targetSlice[0], fieldValues);
    const lastLabel = getResolvedSlotLabel(targetSlice[targetSlice.length - 1], fieldValues);
    const rangeText =
      targetSlice.length === 1
        ? `ใส่รูปลงช่อง “${firstLabel}” แล้วค่ะ`
        : `ใส่รูปเพิ่ม ${targetSlice.length} รูป ตั้งแต่ช่อง “${firstLabel}” ถึง “${lastLabel}” แล้วค่ะ (แตะที่รูปเพื่อสลับเดือนได้เสมอ)`;
    void runBatchUpload(
      targetSlice.map((slot, i) => ({ slot, file: files[i] })),
      rangeText,
    );
  };

  const handleConfirmTwelveStart = (mode: 'months_first' | 'hero_first') => {
    if (!pendingTwelveChoice) return;
    const { files } = pendingTwelveChoice;
    setPendingTwelveChoice(null);

    if (mode === 'months_first') {
      const targets = monthSlots.slice(0, files.length);
      void runBatchUpload(
        targets.map((slot, i) => ({ slot, file: files[i] })),
        'วางรูปเดือนที่ 1–12 แล้วค่ะ เหลือ “รูปหลักตรงกลาง” อีก 1 รูป กรุณาตรวจลำดับแต่ละเดือนนะคะ',
      );
    } else {
      const targets = heroFirstSlots.slice(0, files.length);
      const lastMissing = heroFirstSlots[heroFirstSlots.length - 1];
      const missingLabel = lastMissing ? getResolvedSlotLabel(lastMissing, fieldValues) : 'เดือนสุดท้าย';
      void runBatchUpload(
        targets.map((slot, i) => ({ slot, file: files[i] })),
        `วางรูปหลัก + 11 เดือนแล้วค่ะ เหลือช่อง “${missingLabel}” อีก 1 รูป กรุณาตรวจลำดับแต่ละเดือนนะคะ`,
      );
    }
  };

  const handleAcceptOverSelectFillEmpty = () => {
    if (!pendingOverSelect) return;
    const { files, emptySlots } = pendingOverSelect;
    setPendingOverSelect(null);
    if (emptySlots.length === 0) return;

    const firstLabel = getResolvedSlotLabel(emptySlots[0], fieldValues);
    const pairs = emptySlots.map((slot, i) => ({ slot, file: files[i] }));
    void runBatchUpload(
      pairs,
      `ใส่เฉพาะ ${pairs.length} รูปแรกลงช่องว่าง (เริ่มที่ “${firstLabel}”) และเก็บรูปเดิมไว้ครบแล้วค่ะ`,
    );
  };

  const handleRetryFailedItem = async (item: FailedUploadItem) => {
    await runBatchUpload([{ slot: item.slot, file: item.file }]);
  };

  const handleConfirmClearAll = async () => {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      if (demoClearAll) {
        await demoClearAll();
      } else {
        await Promise.all(
          uploads.map((u) => deleteSlotUpload(orderCode, token, u.slot_id)),
        );
      }
      setSlotUploadStatus({});
      setFailedItems([]);
      setPlacementNotice(null);
      onClearedAllUploads();
      setShowClearConfirm(false);
    } finally {
      setClearingAll(false);
    }
  };

  // =========================================================================
  // Step Validation & Transitions
  // =========================================================================
  const handleNextFromStep2 = () => {
    setStep2Error(null);
    const missingReq = fields.filter(
      (f) => f.is_required && !(fieldValues[f.field_key] ?? '').trim(),
    );
    if (missingReq.length > 0) {
      const first = missingReq[0];
      setStep2Error(`กรุณากรอก “${first.label_th}” ให้เรียบร้อยก่อนไปขั้นถัดไปค่ะ`);
      if (first.field_key !== primaryNameField?.field_key) {
        setShowExtraDetails(true);
      }
      window.setTimeout(() => {
        const el = document.getElementById(`fy-field-${first.field_key}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus();
      }, 100);
      return;
    }
    if (bundleItemMode) {
      bundleItemMode.onFinishItem();
      return;
    }
    goToStep(returnedFromReview ? 4 : 3);
  };

  const handleNextFromStep3 = () => {
    const errs: {
      shipping_name?: string;
      shipping_phone?: string;
      shipping_address?: string;
    } = {};

    if (!(fieldValues.shipping_name ?? '').trim()) {
      errs.shipping_name = 'กรุณากรอกชื่อ-นามสกุลผู้รับพัสดุ';
    }
    const phoneErr = validateThaiPhone(fieldValues.shipping_phone ?? '');
    if (phoneErr) errs.shipping_phone = phoneErr;

    const addrErr = validateThaiAddress(fieldValues.shipping_address ?? '');
    if (addrErr) errs.shipping_address = addrErr;

    setShippingErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      window.setTimeout(() => {
        const el = document.getElementById(`fy-field-${firstKey}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus();
      }, 60);
      return;
    }

    goToStep(4);
  };

  const handleTriggerFinalSubmit = () => {
    if (readOnly || submitting || Boolean(batchProgress)) return;

    // 1. Must have at least 1 saved photo
    if (savedUploadCount === 0) {
      goToStep(1);
      return;
    }

    // 2. Validate required product fields (Step 2)
    const missingReq = fields.filter(
      (f) => f.is_required && !(fieldValues[f.field_key] ?? '').trim(),
    );
    if (missingReq.length > 0) {
      setStep2Error(`กรุณากรอก “${missingReq[0].label_th}” ให้ครบก่อนส่งงานค่ะ`);
      if (missingReq[0].field_key !== primaryNameField?.field_key) {
        setShowExtraDetails(true);
      }
      goToStep(2, true);
      return;
    }

    // 3. Validate shipping fields (Step 3)
    const shipErrs: typeof shippingErrors = {};
    if (!(fieldValues.shipping_name ?? '').trim()) {
      shipErrs.shipping_name = 'กรุณากรอกชื่อ-นามสกุลผู้รับพัสดุ';
    }
    const phoneErr = validateThaiPhone(fieldValues.shipping_phone ?? '');
    if (phoneErr) shipErrs.shipping_phone = phoneErr;
    const addrErr = validateThaiAddress(fieldValues.shipping_address ?? '');
    if (addrErr) shipErrs.shipping_address = addrErr;

    if (Object.keys(shipErrs).length > 0) {
      setShippingErrors(shipErrs);
      goToStep(3, true);
      return;
    }

    // 4. If incomplete slots -> ask explicit confirmation
    if (missingSlots.length > 0) {
      setIncompleteConfirmOpen(true);
      return;
    }

    onConfirmSubmit(false);
  };

  // Sticky Mobile Bottom Bar Config
  const mobileBar = (() => {
    if (readOnly) return null;
    if (step === 1) {
      if (savedUploadCount === 0) {
        return {
          statusTop: `เลือกแล้ว 0/${totalSlotCount}`,
          statusSub: isGridRing
            ? 'รูปหลัก 1 รูป + เดือนที่ 1–12'
            : isSingleSlotProduct
              ? 'เลือกรูปหลัก 1 รูป'
              : `เตรียมรูปภาพ ${totalSlotCount} รูป`,
          primaryLabel: batchProgress ? 'กำลังส่ง...' : 'เลือกรูปจากเครื่อง',
          primaryTone: 'emerald' as const,
          disabled: Boolean(batchProgress),
          onPrimary: () => multiInputRef.current?.click(),
          secondaryLabel: null as string | null,
          onSecondary: undefined,
        };
      }
      if (missingSlots.length > 0) {
        return {
          statusTop: `เลือกแล้ว ${selectedTotalCount}/${totalSlotCount}`,
          statusSub: `บันทึกแล้ว ${savedUploadCount} · เหลือ ${missingSlots.length} ช่อง`,
          primaryLabel: batchProgress ? 'กำลังส่ง...' : 'เลือกรูปเพิ่ม',
          primaryTone: 'emerald' as const,
          disabled: Boolean(batchProgress),
          onPrimary: () => multiInputRef.current?.click(),
          secondaryLabel: 'แต่งกรอบ →',
          onSecondary: () => goToStep(returnedFromReview ? 4 : 2),
        };
      }
      return {
        statusTop: isSingleSlotProduct
          ? 'อัปโหลดรูปเรียบร้อยแล้ว'
          : `ครบทั้ง ${savedUploadCount}/${totalSlotCount} รูปแล้ว`,
        statusSub: isSingleSlotProduct
          ? 'แตะที่รูปเพื่อเปลี่ยนรูปได้เสมอ'
          : 'แตะที่รูปเพื่อสลับตำแหน่งได้เสมอ',
        primaryLabel: returnedFromReview ? 'กลับหน้าตรวจสอบ' : 'แต่งกรอบ',
        primaryTone: 'coral' as const,
        disabled: Boolean(batchProgress),
        onPrimary: () => goToStep(returnedFromReview ? 4 : 2),
        secondaryLabel: null as string | null,
        onSecondary: undefined,
      };
    }

    if (step === 2) {
      const nameVal = primaryNameField
        ? (fieldValues[primaryNameField.field_key] ?? '').trim()
        : (fieldValues.frame_caption ?? '').trim();
      return {
        statusTop: 'ขั้นที่ 2 · แต่งกรอบ',
        statusSub: nameVal
          ? `ข้อความ: ${nameVal}`
          : features.allowText
            ? 'เขียนข้อความหรือปรับตัวเลือกกรอบ (ไม่บังคับ)'
            : 'ปรับตัวเลือกกรอบตามต้องการ',
        primaryLabel: bundleItemMode
          ? `เสร็จสิ้นชิ้นที่ ${bundleItemMode.itemIndex}`
          : returnedFromReview
            ? 'กลับหน้าตรวจสอบ'
            : 'กรอกที่อยู่',
        primaryTone: 'coral' as const,
        disabled: false,
        onPrimary: handleNextFromStep2,
        secondaryLabel: 'ย้อนกลับ',
        onSecondary: () => goToStep(1),
      };
    }

    if (step === 3) {
      return {
        statusTop: 'ขั้นที่ 3 · จัดส่ง',
        statusSub: 'ชื่อผู้รับ เบอร์โทร และที่อยู่',
        primaryLabel: 'ตรวจสอบข้อมูล',
        primaryTone: 'coral' as const,
        disabled: false,
        onPrimary: handleNextFromStep3,
        secondaryLabel: 'ย้อนกลับ',
        onSecondary: () => goToStep(2),
      };
    }

    return {
      statusTop: `รูป ${savedUploadCount}/${totalSlotCount} ช่อง`,
      statusSub:
        missingSlots.length === 0 ? 'พร้อมยืนยันส่งรูปให้ร้าน' : `ยังขาด ${missingSlots.length} ช่อง`,
      primaryLabel: submitting ? 'กำลังส่ง...' : 'ยืนยันส่งรูปให้ร้าน',
      primaryTone: 'coral' as const,
      disabled: submitting || Boolean(batchProgress) || savedUploadCount === 0,
      onPrimary: handleTriggerFinalSubmit,
      secondaryLabel: 'ย้อนกลับ',
      onSecondary: () => goToStep(3),
    };
  })();

  const allStepsMeta: { num: FirstYearStep; label: string; done: boolean }[] = [
    { num: 1, label: 'เลือกรูป', done: isStep1Done && step !== 1 },
    { num: 2, label: 'แต่งกรอบ', done: isStep2Done && step > 2 },
    { num: 3, label: 'จัดส่ง', done: isStep3Done && step > 3 },
    { num: 4, label: 'ตรวจสอบ', done: readOnly },
  ];
  const stepsMeta = bundleItemMode ? allStepsMeta.slice(0, 2) : allStepsMeta;

  const renderFramePreview = (opts?: { compact?: boolean }) => {
    const singleSlotUpload =
      isSingleSlotProduct && slots[0] ? uploadsBySlotId.get(slots[0].id) : undefined;
    const autoSingleOrientation: 'landscape' | 'portrait' =
      singleSlotUpload?.width &&
      singleSlotUpload?.height &&
      singleSlotUpload.width > singleSlotUpload.height * 1.03
        ? 'landscape'
        : 'portrait';
    const currentSingleOrientation: 'landscape' | 'portrait' =
      fieldValues.frame_orientation === 'landscape'
        ? 'landscape'
        : fieldValues.frame_orientation === 'portrait'
          ? 'portrait'
          : autoSingleOrientation;

    return (
      <div className="relative space-y-2.5">
        {swapping && (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-white/80 backdrop-blur-[1px]">
            <div className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#302D2B] shadow-md ring-1 ring-[#EAE8E5]">
              <Loader2 className="h-4 w-4 animate-spin text-[#C65137]" />
              กำลังสลับตำแหน่งรูป...
            </div>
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
          onSelectSlot={onSelectSlot}
          showSampleGuideWhenEmpty={!readOnly && step === 1 && isGridRing}
          slotUploadStatus={slotUploadStatus}
          onExpandPreview={opts?.compact ? undefined : () => setShowZoomModal(true)}
          showMockupDisclaimer
        />
        {isSingleSlotProduct && !opts?.compact && !readOnly && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-[#78726D]">แนวกรอบ:</span>
            <div className="inline-flex rounded-full border border-[#EAE8E5] bg-[#FAF9F7] p-0.5">
              <button
                type="button"
                onClick={() => onChangeField('frame_orientation', 'portrait')}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                  currentSingleOrientation === 'portrait'
                    ? 'bg-[#302D2B] text-white shadow-xs'
                    : 'text-[#5A544F] hover:text-[#302D2B]'
                }`}
              >
                <span className="inline-block h-3.5 w-2.5 rounded-[2px] border border-current" />
                แนวตั้ง
              </button>
              <button
                type="button"
                onClick={() => onChangeField('frame_orientation', 'landscape')}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition ${
                  currentSingleOrientation === 'landscape'
                    ? 'bg-[#302D2B] text-white shadow-xs'
                    : 'text-[#5A544F] hover:text-[#302D2B]'
                }`}
              >
                <span className="inline-block h-2.5 w-3.5 rounded-[2px] border border-current" />
                แนวนอน
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-32 lg:pb-12">
      {/* Hidden Multi-Photo Input */}
      <input
        ref={multiInputRef}
        type="file"
        multiple={!isSingleSlotProduct}
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

      {/* =====================================================================
          4-STEP PROGRESS BAR + UNIFIED SAVE/NETWORK PILL
         ===================================================================== */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-white p-3.5 shadow-sm sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#302D2B]">
              ขั้นที่ {step} จาก {stepsMeta.length} · {stepsMeta[step - 1]?.label}
            </span>
          </div>

          {/* Save / Offline Indicator */}
          {!isOnline ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF3DD] px-2.5 py-1 text-[11px] font-semibold text-[#835611]">
              <CloudOff className="h-3.5 w-3.5" />
              รอเชื่อมต่ออินเทอร์เน็ต
            </span>
          ) : saveState === 'saving' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F7F6F4] px-2.5 py-1 text-[11px] font-medium text-[#78726D]">
              <Loader2 className="h-3 w-3 animate-spin text-[#C65137]" />
              กำลังบันทึก...
            </span>
          ) : saveState === 'saved' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#E5F6ED] px-2.5 py-1 text-[11px] font-semibold text-[#146145]">
              <Check className="h-3 w-3" />
              บันทึกอัตโนมัติแล้ว
            </span>
          ) : saveState === 'error' ? (
            <button
              type="button"
              onClick={onRetrySave}
              className="inline-flex items-center gap-1 rounded-full bg-[#FDECEC] px-2.5 py-1 text-[11px] font-semibold text-[#A5323A]"
            >
              <RefreshCw className="h-3 w-3" />
              บันทึกไม่สำเร็จ · ลองใหม่
            </button>
          ) : null}
        </div>

        <nav
          aria-label="ขั้นตอนการส่งรูปกรอบ"
          className={`grid gap-1.5 ${bundleItemMode ? 'grid-cols-2' : 'grid-cols-4'}`}
        >
          {stepsMeta.map((s) => {
            const isCurrent = step === s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => goToStep(s.num)}
                aria-current={isCurrent ? 'step' : undefined}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-center transition sm:flex-row sm:gap-1.5 sm:px-2.5 ${
                  isCurrent
                    ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                    : s.done
                      ? 'border-[#C5E9D6] bg-[#E5F6ED]/65 text-[#146145]'
                      : 'border-[#EAE8E5] bg-white text-[#78726D] hover:bg-[#FAF9F7]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    isCurrent
                      ? 'bg-[#C65137] text-white'
                      : s.done
                        ? 'bg-[#146145] text-white'
                        : 'bg-[#F0EDE8] text-[#78726D]'
                  }`}
                >
                  {s.done ? <Check className="h-3 w-3" /> : s.num}
                </span>
                <span className="truncate text-[11px] font-semibold sm:text-xs">{s.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Swap Mode Banner */}
      {swapSourceSlotId && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#C65137]/40 bg-[#FDF6F4] px-4 py-3 text-xs text-[#302D2B] sm:text-sm">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 shrink-0 text-[#C65137]" />
            <span>
              <strong>โหมดสลับตำแหน่ง:</strong> แตะช่องปลายทางที่ต้องการ (สลับได้ทั้งเดือนและรูปหลัก
              ช่องว่างจะย้ายรูปไปแทนโดยไม่เสียจำนวน)
            </span>
          </div>
          <button
            type="button"
            onClick={onCancelSwap}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border border-[#EAE8E5] bg-white px-3 text-xs font-semibold text-[#302D2B]"
          >
            <X className="h-3.5 w-3.5" />
            ยกเลิก
          </button>
        </div>
      )}

      {/* =====================================================================
          DESKTOP 2-COLUMN SPLIT (Left: Sticky Live Frame | Right: Active Step)
          MOBILE: Single focused column
         ===================================================================== */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN (Desktop always visible; Mobile visible on Step 1 & compact toggle on Step 2) */}
        <div
          className={`lg:sticky lg:top-[74px] lg:col-span-6 ${
            step === 1 ? 'block' : step === 2 ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="rounded-2xl border border-[#EAE8E5] bg-white p-3.5 shadow-sm sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#302D2B] sm:text-lg">
                  {step === 1 ? product.name : 'ตัวอย่างกรอบแบบเรียลไทม์'}
                </h2>
                <p className="text-xs text-[#78726D]">
                  {step === 1
                    ? isGridRing
                      ? 'เตรียมรูปหลัก 1 รูป + รูปอายุ 1–12 เดือน (เดือนละ 1 รูป)'
                      : isClockRing
                        ? 'เตรียมรูปภาพ 12 รูป เรียงตามเข็มนาฬิกา (1–12 นาฬิกา)'
                        : isSingleSlotProduct
                          ? 'เลือกรูปที่เห็นใบหน้าหรือองค์ประกอบชัด แสงไม่ย้อน'
                          : `เตรียมรูปภาพ ${totalSlotCount} รูปสำหรับแต่ละช่อง`
                    : 'เปลี่ยนชื่อ สีกรอบ หรือสีพื้นหลัง ตัวอย่างจะอัปเดตทันที'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                    savedUploadCount >= totalSlotCount
                      ? 'bg-[#E5F6ED] text-[#146145]'
                      : 'bg-[#FDF3DD] text-[#835611]'
                  }`}
                >
                  เลือกแล้ว {selectedTotalCount}/{totalSlotCount}
                </span>
              </div>
            </div>

            {renderFramePreview()}

            {/* Server-saved vs uploading progress strip */}
            {batchProgress && (
              <div className="mt-3 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED]/70 p-3">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#146145]">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {batchProgress.label}
                  </span>
                  <span className="tabular-nums">
                    {batchProgress.done}/{batchProgress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white">
                  <div
                    className="h-full rounded-full bg-[#1E7E52] transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        10,
                        Math.round((batchProgress.done / Math.max(1, batchProgress.total)) * 100),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: ACTIVE STEP CONTROLS */}
        <div className="space-y-4 lg:col-span-6">
          {/* =================================================================
              STEP 1: เลือกรูปและแก้ไขลำดับ
             ================================================================= */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm sm:p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h1 className="text-lg font-bold text-[#302D2B]">
                      1. เลือกรูปภาพ ({totalSlotCount} ช่อง)
                    </h1>
                    <span className="text-xs font-semibold text-[#78726D] tabular-nums">
                      บันทึกแล้ว {savedUploadCount}/{totalSlotCount}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#78726D] sm:text-sm">
                    {isSingleSlotProduct
                      ? 'แตะที่ช่องรูปด้านบนหรือปุ่มสีเขียวด้านล่างเพื่อเลือกรูปจากเครื่อง เปลี่ยนรูปใหม่ได้ตลอดค่ะ'
                      : 'แตะที่ช่องที่ต้องการโดยตรง หรือกดปุ่มด้านล่างเพื่อเลือกหลายรูปพร้อมกันได้เลยค่ะ แก้รูปหรือสลับตำแหน่งทีหลังได้ตลอดโดยไม่ต้องเริ่มใหม่'}
                  </p>
                </div>

                {/* Primary Multi-Select Button (Emerald Green #1E7E52 for high contrast) */}
                {!readOnly && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={Boolean(batchProgress)}
                      onClick={() => {
                        if (isSingleSlotProduct && slots[0] && savedUploadCount > 0) {
                          onSelectSlot(slots[0]);
                          return;
                        }
                        multiInputRef.current?.click();
                      }}
                      className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#1E7E52] px-5 py-3 text-base font-bold text-white shadow-[0_8px_20px_rgba(30,126,82,0.28)] transition hover:bg-[#176441] active:scale-[0.98] disabled:opacity-55"
                    >
                      {batchProgress ? (
                        <>
                          <Loader2 className="h-5 w-5 animate-spin" />
                          {batchProgress.label}
                        </>
                      ) : (
                        <>
                          <ImagePlus className="h-5 w-5" />
                          {savedUploadCount === 0
                            ? isSingleSlotProduct
                              ? 'เลือกรูปจากเครื่อง'
                              : `เลือกรูปจากเครื่อง (เลือกพร้อมกันได้ ${totalSlotCount} รูป)`
                            : missingSlots.length > 0
                              ? `เลือกรูปเพิ่ม (ยังว่างอีก ${missingSlots.length} ช่อง)`
                              : 'เปลี่ยนรูปใหม่'}
                        </>
                      )}
                    </button>
                    <p className="text-center text-[11.5px] text-[#78726D]">
                      รองรับ JPG, PNG, WebP และ HEIC จาก iPhone · บันทึกอัตโนมัติทีละรูป
                    </p>
                  </div>
                )}

                {/* Placement / Sequence Check Notice */}
                {placementNotice && (
                  <div className="flex items-start justify-between gap-2.5 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED]/75 px-3.5 py-2.5 text-xs leading-relaxed text-[#146145]">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{placementNotice}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlacementNotice(null)}
                      aria-label="ปิดข้อความ"
                      className="shrink-0 p-0.5 text-[#146145]/70 hover:text-[#146145]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {/* Failed Upload Retry List */}
                {failedItems.length > 0 && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      มี {failedItems.length} ช่องที่อัปโหลดไม่สำเร็จ (รูปช่องอื่นบันทึกไว้แล้วค่ะ)
                    </p>
                    <div className="space-y-1.5">
                      {failedItems.map((item) => (
                        <div
                          key={item.slot.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-xs ring-1 ring-rose-200"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[#302D2B]">
                              ช่อง {getResolvedSlotLabel(item.slot, fieldValues)}
                            </p>
                            <p className="truncate text-[11px] text-rose-700">{item.error}</p>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(batchProgress)}
                            onClick={() => void handleRetryFailedItem(item)}
                            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full bg-[#C65137] px-3 text-xs font-semibold text-white hover:bg-[#AE422A]"
                          >
                            <RefreshCw className="h-3 w-3" />
                            ลองใหม่
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Non-blocking Warnings (Low-Res / Duplicate) */}
                {(lowResCount > 0 || duplicateHashes.size > 0) && (
                  <div className="rounded-xl border border-[#F4DFB3] bg-[#FDF3DD]/80 px-3.5 py-2.5 text-xs text-[#835611] space-y-1">
                    {lowResCount > 0 && (
                      <p>• มี {lowResCount} ช่องที่ความละเอียดต่ำกว่า 800px แนะนำใช้ภาพต้นฉบับหากมีค่ะ</p>
                    )}
                    {duplicateHashes.size > 0 && (
                      <p>• พบภาพซ้ำกันในบางช่อง แตะที่ช่องที่มีไอคอนเตือนเพื่อตรวจสอบได้ค่ะ</p>
                    )}
                  </div>
                )}

                {/* Missing Slots Quick Chips (tap to jump straight into uploading that slot) */}
                {!readOnly && savedUploadCount > 0 && missingSlots.length > 0 && (
                  <div className="rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] p-3">
                    <p className="mb-2 text-xs font-semibold text-[#5A544F]">
                      ช่องที่ยังขาด ({missingSlots.length} ช่อง) · แตะเพื่อใส่รูปช่องนั้นโดยตรง:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {missingSlots.map((slot) => (
                        <button
                          key={slot.id}
                          type="button"
                          onClick={() => onSelectSlot(slot)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#EAE8E5] bg-white px-3 text-xs font-semibold text-[#302D2B] transition hover:border-[#1E7E52] hover:text-[#1E7E52] active:scale-95"
                        >
                          <ImagePlus className="h-3 w-3" />
                          {isCenterHeroSlot(slot)
                            ? 'รูปหลักตรงกลาง'
                            : getResolvedSlotLabel(slot, fieldValues)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Clear All Photos + Desktop Next Button */}
                {!readOnly && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE8E5] pt-3.5">
                    {savedUploadCount > 0 ? (
                      <button
                        type="button"
                        disabled={Boolean(batchProgress) || clearingAll}
                        onClick={() => setShowClearConfirm(true)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#A5323A] transition hover:bg-[#FDECEC]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        ล้างรูปทั้งหมด
                      </button>
                    ) : (
                      <span className="text-xs text-[#78726D]">
                        ยังไม่มีรูปที่เลือก · เลือกทีละรูปหรือหลายรูปก็ได้
                      </span>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(batchProgress)}
                      onClick={() => goToStep(returnedFromReview ? 4 : 2)}
                      className="hidden lg:inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] disabled:opacity-50"
                    >
                      <span>{returnedFromReview ? 'กลับหน้าตรวจสอบ' : 'ถัดไป: แต่งกรอบ'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              STEP 2: แต่งกรอบ (ชื่อบนกรอบก่อน -> สีกรอบ -> สีพื้นหลัง -> ขนาด/ความลึก -> รายละเอียดเพิ่มเติม)
             ================================================================= */}
          {step === 2 && (
            <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm sm:p-5 space-y-6">
              <div className="border-b border-[#EAE8E5] pb-3.5">
                <h1 className="text-lg font-bold text-[#302D2B]">2. แต่งกรอบและข้อความ</h1>
                <p className="mt-0.5 text-xs text-[#78726D] sm:text-sm">
                  ระบุชื่อที่จะพิมพ์บนกรอบและเลือกโทนสีที่ชอบ (ชื่อผู้รับพัสดุจะกรอกแยกในขั้นถัดไปค่ะ)
                </p>
              </div>

              {step2Error && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{step2Error}</span>
                </div>
              )}

              {/* 2.1 ชื่อบนกรอบ / ข้อความบนรูป (controlled by features.allowText) */}
              {features.allowText && primaryNameField && (
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor={`fy-field-${primaryNameField.field_key}`}
                      className="text-sm font-bold text-[#302D2B] sm:text-base"
                    >
                      {primaryNameField.field_key === 'child_name'
                        ? 'ชื่อบนกรอบ'
                        : primaryNameField.label_th}
                      {primaryNameField.is_required ? (
                        <span className="ml-1 text-[#C65137]">*</span>
                      ) : (
                        <span className="ml-1.5 text-xs font-normal text-[#78726D]">(ไม่บังคับ)</span>
                      )}
                    </label>
                    {primaryNameField.max_length && (
                      <span className="text-xs text-[#78726D] tabular-nums">
                        {(fieldValues[primaryNameField.field_key] ?? '').length}/
                        {primaryNameField.max_length}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id={`fy-field-${primaryNameField.field_key}`}
                      type="text"
                      disabled={readOnly}
                      maxLength={primaryNameField.max_length ?? 25}
                      value={fieldValues[primaryNameField.field_key] ?? ''}
                      onChange={(e) => {
                        setStep2Error(null);
                        onChangeField(primaryNameField.field_key, e.target.value);
                      }}
                      placeholder="เช่น น้องมะลิ หรือ NONG MALI"
                      className="input-minimal min-h-[48px] bg-white text-base font-semibold text-[#302D2B]"
                    />
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenEmojiTrayKey((cur) =>
                            cur === primaryNameField.field_key ? null : primaryNameField.field_key,
                          )
                        }
                        title="เพิ่มสัญลักษณ์ในชื่อ"
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition ${
                          openEmojiTrayKey === primaryNameField.field_key
                            ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                            : 'border-[#EAE8E5] bg-white text-[#5A544F] hover:bg-[#F7F6F4]'
                        }`}
                      >
                        <SmilePlus className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                  <p className="text-[11.5px] text-[#78726D]">
                    รองรับทั้งภาษาไทยและภาษาอังกฤษ · ตัวอย่างด้านบนจะแสดงคำสะกดตามที่พิมพ์ทันที
                  </p>
                  {openEmojiTrayKey === primaryNameField.field_key && !readOnly && (
                    <SymbolPickerTray
                      disabled={readOnly}
                      onSelect={(sym) => {
                        const cur = fieldValues[primaryNameField.field_key] ?? '';
                        const next = cur + sym;
                        if (primaryNameField.max_length && next.length > primaryNameField.max_length)
                          return;
                        onChangeField(primaryNameField.field_key, next);
                      }}
                    />
                  )}
                </div>
              )}

              {/* Optional Caption input for products like รูปวาด+กรอบ 4x6 that allow text without a required DB field */}
              {useFallbackCaptionText && (
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="fy-field-frame_caption"
                      className="text-sm font-bold text-[#302D2B] sm:text-base"
                    >
                      ข้อความบนรูป / กรอบ{' '}
                      <span className="text-xs font-normal text-[#78726D]">(ไม่บังคับ)</span>
                    </label>
                    <span className="text-xs text-[#78726D] tabular-nums">
                      {(fieldValues.frame_caption ?? '').length}/60
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="fy-field-frame_caption"
                      type="text"
                      disabled={readOnly}
                      maxLength={60}
                      value={fieldValues.frame_caption ?? ''}
                      onChange={(e) => onChangeField('frame_caption', e.target.value)}
                      placeholder="เช่น Happy Birthday, ชื่อคนสำคัญ หรือเว้นว่างไว้ได้ค่ะ"
                      className="input-minimal min-h-[48px] bg-white text-base font-semibold text-[#302D2B]"
                    />
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenEmojiTrayKey((cur) =>
                            cur === 'frame_caption' ? null : 'frame_caption',
                          )
                        }
                        title="เพิ่มสัญลักษณ์ในข้อความ"
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border transition ${
                          openEmojiTrayKey === 'frame_caption'
                            ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                            : 'border-[#EAE8E5] bg-white text-[#5A544F] hover:bg-[#F7F6F4]'
                        }`}
                      >
                        <SmilePlus className="h-5 w-5" />
                      </button>
                    )}
                  </div>
                  <p className="text-[11.5px] text-[#78726D]">
                    หากไม่ต้องการใส่ข้อความบนรูป สามารถเว้นว่างไว้แล้วกดถัดไปได้เลยค่ะ
                  </p>
                  {openEmojiTrayKey === 'frame_caption' && !readOnly && (
                    <SymbolPickerTray
                      disabled={readOnly}
                      onSelect={(sym) => {
                        const cur = fieldValues.frame_caption ?? '';
                        const next = cur + sym;
                        if (next.length > 60) return;
                        onChangeField('frame_caption', next);
                      }}
                    />
                  )}
                </div>
              )}

              {/* 2.2 สีกรอบ (Frame Color) */}
              {frameColorVariant && (() => {
                const isSingleOrLocked =
                  frameColorVariant.options.length <= 1 || lockedKeySet.has(frameColorVariant.key);
                const curVal =
                  selectedVariant[frameColorVariant.key] ?? frameColorVariant.default ?? '';
                const curOpt = frameColorVariant.options.find((o) => o.value === curVal);

                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#302D2B]">
                        {frameColorVariant.label}:{' '}
                        <span className="text-[#C65137]">{curOpt?.label ?? curVal}</span>
                      </span>
                      {lockedKeySet.has(frameColorVariant.key) && !readOnly && (
                        <button
                          type="button"
                          onClick={() => setOverrideLocked(true)}
                          className="text-xs font-semibold text-[#78726D] underline underline-offset-2"
                        >
                          เปลี่ยนตัวเลือก
                        </button>
                      )}
                    </div>

                    {isSingleOrLocked ? (
                      <div className="flex items-center gap-2.5 rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] px-3.5 py-2.5 text-sm font-semibold text-[#302D2B]">
                        <span
                          className="h-5 w-5 rounded-full ring-1 ring-black/15"
                          style={{
                            background:
                              curOpt?.colorHex ?? FRAME_SWATCH_MAP[curVal] ?? '#FFFFFF',
                          }}
                        />
                        <span>{curOpt?.label ?? curVal}</span>
                        <span className="ml-auto rounded-full bg-[#E5F6ED] px-2 py-0.5 text-[11px] font-semibold text-[#146145]">
                          ยืนยันไว้แล้ว
                        </span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        {frameColorVariant.options.map((opt: VariantOption) => {
                          const active = curVal === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={readOnly}
                              onClick={() => onChangeVariant(frameColorVariant.key, opt.value)}
                              className={`flex min-h-[54px] items-center justify-between gap-2.5 rounded-2xl border-2 px-3.5 py-2.5 text-left transition active:scale-[0.98] ${
                                active
                                  ? 'border-[#C65137] bg-[#FDF6F4]'
                                  : 'border-[#EAE8E5] bg-white hover:border-[#D4CFC9]'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span
                                  className="h-7 w-7 shrink-0 rounded-full shadow-inner ring-1 ring-black/15"
                                  style={{
                                    background:
                                      opt.colorHex ?? FRAME_SWATCH_MAP[opt.value] ?? '#FFFFFF',
                                  }}
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-[#302D2B]">
                                    {opt.label}
                                  </p>
                                  {typeof opt.priceDelta === 'number' && opt.priceDelta !== 0 && (
                                    <p className="text-[11px] font-semibold text-[#C65137] tabular-nums">
                                      {opt.priceDelta > 0 ? `+฿${opt.priceDelta}` : `-฿${Math.abs(opt.priceDelta)}`}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                  active
                                    ? 'border-[#C65137] bg-[#C65137] text-white'
                                    : 'border-[#D4CFC9] bg-white'
                                }`}
                              >
                                {active && <Check className="h-3 w-3" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 2.3 สีพื้นหลัง (only shown when features.allowBackgroundColor is enabled!) */}
              {features.allowBackgroundColor && (isClockRing ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#302D2B]">
                      <Palette className="h-4 w-4 text-[#C65137]" />
                      สีพื้นหลัง 2 ชั้น: <span className="text-[#C65137]">{currentBgToneLabel}</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F5F3F0] p-1">
                    <button
                      type="button"
                      onClick={() => setClockBgTab('presets')}
                      className={`min-h-[40px] rounded-xl px-3 text-xs font-semibold transition ${
                        clockBgTab === 'presets'
                          ? 'bg-white text-[#302D2B] shadow-sm'
                          : 'text-[#78726D]'
                      }`}
                    >
                      คู่สีแนะนำ (10 เฉด)
                    </button>
                    <button
                      type="button"
                      onClick={() => setClockBgTab('custom')}
                      className={`min-h-[40px] rounded-xl px-3 text-xs font-semibold transition ${
                        clockBgTab === 'custom'
                          ? 'bg-white text-[#302D2B] shadow-sm'
                          : 'text-[#78726D]'
                      }`}
                    >
                      เลือกสีเอง 2 ชั้น
                    </button>
                  </div>

                  {clockBgTab === 'presets' ? (
                    <div className="grid grid-cols-2 gap-2">
                      {CLOCK_BG_PRESETS.map((preset) => {
                        const active =
                          selectedVariant?.bg_tone === preset.id ||
                          (!selectedVariant?.bg_tone && preset.id === CLOCK_BG_PRESETS[0].id);
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={readOnly}
                            onClick={() =>
                              applyVariantUpdates({
                                bg_tone: preset.id,
                                bg_outer: preset.outerHex,
                                bg_inner: preset.innerHex,
                              })
                            }
                            className={`flex min-h-[54px] items-center gap-2.5 rounded-2xl border-2 px-3 py-2 text-left transition active:scale-[0.98] ${
                              active
                                ? 'border-[#C65137] bg-[#FDF6F4]'
                                : 'border-[#EAE8E5] bg-white hover:border-[#D4CFC9]'
                            }`}
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ring-black/10"
                              style={{ backgroundColor: preset.outerHex }}
                            >
                              <span
                                className="h-4 w-4 rounded-full ring-1 ring-black/10"
                                style={{ backgroundColor: preset.innerHex }}
                              />
                            </span>
                            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#302D2B]">
                              {preset.nameTh}
                            </span>
                            {active && (
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#C65137] text-white">
                                <Check className="h-3 w-3" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-2xl border border-[#EAE8E5] bg-[#FAF9F7] p-3.5">
                      <div>
                        <p className="mb-2 text-xs font-bold text-[#302D2B]">ชั้นที่ 1: พื้นหลังด้านนอก</p>
                        <div className="flex flex-wrap gap-2">
                          {SOFT_PASTEL_SWATCHES.map((sw) => {
                            const active =
                              resolvedClockColors.outerHex.toLowerCase() === sw.hex.toLowerCase();
                            return (
                              <button
                                key={`outer-${sw.hex}`}
                                type="button"
                                disabled={readOnly}
                                title={sw.name}
                                onClick={() =>
                                  applyVariantUpdates({
                                    bg_tone: 'custom_2layer',
                                    bg_outer: sw.hex,
                                    bg_inner: resolvedClockColors.innerHex,
                                  })
                                }
                                className={`h-8 w-8 rounded-full ring-2 transition ${
                                  active ? 'ring-[#C65137] ring-offset-2' : 'ring-black/10'
                                }`}
                                style={{ backgroundColor: sw.hex }}
                              />
                            );
                          })}
                        </div>
                      </div>
                      <div className="border-t border-[#EAE8E5] pt-3">
                        <p className="mb-2 text-xs font-bold text-[#302D2B]">ชั้นที่ 2: วงกลมหน้าปัดด้านใน</p>
                        <div className="flex flex-wrap gap-2">
                          {SOFT_PASTEL_SWATCHES.map((sw) => {
                            const active =
                              resolvedClockColors.innerHex.toLowerCase() === sw.hex.toLowerCase();
                            return (
                              <button
                                key={`inner-${sw.hex}`}
                                type="button"
                                disabled={readOnly}
                                title={sw.name}
                                onClick={() =>
                                  applyVariantUpdates({
                                    bg_tone: 'custom_2layer',
                                    bg_outer: resolvedClockColors.outerHex,
                                    bg_inner: sw.hex,
                                  })
                                }
                                className={`h-8 w-8 rounded-full ring-2 transition ${
                                  active ? 'ring-[#C65137] ring-offset-2' : 'ring-black/10'
                                }`}
                                style={{ backgroundColor: sw.hex }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#302D2B]">
                    <Palette className="h-4 w-4 text-[#C65137]" />
                    สีพื้นหลัง: <span className="text-[#C65137]">{currentBgToneLabel}</span>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {(bgToneVariant
                    ? bgToneVariant.options.map((o) => ({
                        value: o.value,
                        label: o.label,
                        hex: o.colorHex ?? FRAME_SWATCH_MAP[o.value] ?? '#FDFCFA',
                      }))
                    : bgToneField?.options?.length
                      ? bgToneField.options.map((o) => ({
                          value: o.value,
                          label: splitLabelAndHint(o.label).main,
                          hex: o.colorHex ?? FRAME_SWATCH_MAP[o.value] ?? '#FDFCFA',
                        }))
                      : DEFAULT_BG_TONE_OPTIONS
                  ).map((sw) => {
                    const active = currentBgToneKey === sw.value;
                    return (
                      <button
                        key={sw.value}
                        type="button"
                        disabled={readOnly}
                        onClick={() => {
                          if (bgToneVariant) {
                            onChangeVariant(bgToneVariant.key, sw.value);
                          } else {
                            onChangeField('bg_tone', sw.value);
                          }
                        }}
                        className={`relative flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-1.5 py-2 text-center transition active:scale-[0.97] ${
                          active
                            ? 'border-[#C65137] bg-[#FDF6F4]'
                            : 'border-[#EAE8E5] bg-white hover:border-[#D4CFC9]'
                        }`}
                      >
                        <span
                          className={`relative flex h-7 w-7 items-center justify-center rounded-full shadow-inner ring-1 ${
                            active ? 'ring-[#C65137]' : 'ring-black/15'
                          }`}
                          style={{ background: sw.hex }}
                        >
                          {active && (
                            <Check className="h-3.5 w-3.5 text-[#302D2B]" strokeWidth={2.5} />
                          )}
                        </span>
                        <span className="w-full truncate text-[11px] font-semibold text-[#302D2B]">
                          {sw.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              ))}

              {/* 2.4 ขนาดและความลึก (Real product variants from DB) */}
              {otherVariants.map((variant) => {
                const isSingleOrLocked =
                  variant.options.length <= 1 || lockedKeySet.has(variant.key);
                const curVal = selectedVariant[variant.key] ?? variant.default ?? '';
                const curOpt = variant.options.find((o) => o.value === curVal);

                return (
                  <div key={variant.key} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#302D2B]">
                        {variant.label}:{' '}
                        <span className="text-[#C65137]">
                          {splitLabelAndHint(curOpt?.label ?? curVal).main}
                        </span>
                      </span>
                      {lockedKeySet.has(variant.key) && !readOnly && (
                        <button
                          type="button"
                          onClick={() => setOverrideLocked(true)}
                          className="text-xs font-semibold text-[#78726D] underline underline-offset-2"
                        >
                          เปลี่ยนตัวเลือก
                        </button>
                      )}
                    </div>

                    {isSingleOrLocked ? (
                      <div className="flex items-center justify-between rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] px-3.5 py-2.5 text-sm font-semibold text-[#302D2B]">
                        <span>{curOpt?.label ?? curVal}</span>
                        <span className="rounded-full bg-[#E5F6ED] px-2 py-0.5 text-[11px] font-semibold text-[#146145]">
                          {lockedKeySet.has(variant.key) ? 'ตามออเดอร์' : 'ค่ามาตรฐาน'}
                        </span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {variant.options.map((opt) => {
                          const active = curVal === opt.value;
                          const { main, hint } = splitLabelAndHint(opt.label);
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={readOnly}
                              onClick={() => onChangeVariant(variant.key, opt.value)}
                              className={`flex min-h-[54px] items-center justify-between gap-3 rounded-2xl border-2 px-3.5 py-2.5 text-left transition active:scale-[0.98] ${
                                active
                                  ? 'border-[#C65137] bg-[#FDF6F4]'
                                  : 'border-[#EAE8E5] bg-white hover:border-[#D4CFC9]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#302D2B]">{main}</p>
                                {hint && (
                                  <p className="text-[11.5px] text-[#78726D]">{hint}</p>
                                )}
                                {typeof opt.priceDelta === 'number' && opt.priceDelta !== 0 && (
                                  <p className="mt-0.5 text-[11.5px] font-bold text-[#C65137] tabular-nums">
                                    {opt.priceDelta > 0
                                      ? `เพิ่ม ฿${opt.priceDelta.toLocaleString('th-TH')}`
                                      : `ลด ฿${Math.abs(opt.priceDelta).toLocaleString('th-TH')}`}
                                  </p>
                                )}
                              </div>
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                  active
                                    ? 'border-[#C65137] bg-[#C65137] text-white'
                                    : 'border-[#D4CFC9] bg-white'
                                }`}
                              >
                                {active && <Check className="h-3 w-3" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Real Price Delta Notice (only if any variant affects price) */}
              {priceBreakdown.delta !== 0 && (
                <div className="flex items-center justify-between rounded-xl border border-[#F4DFB3] bg-[#FDF3DD]/70 px-3.5 py-2.5 text-xs text-[#835611]">
                  <span>ยอดรวมตามตัวเลือกปัจจุบัน</span>
                  <span className="font-bold tabular-nums">
                    ฿{priceBreakdown.total.toLocaleString('th-TH')} (รวมส่วนต่าง{' '}
                    {priceBreakdown.delta > 0 ? '+' : ''}฿{priceBreakdown.delta.toLocaleString('th-TH')})
                  </span>
                </div>
              )}

              {/* 2.5 รายละเอียดเพิ่มเติม (Folded Accordion) */}
              {(extraFields.length > 0 || (features.allowEditSlotLabels && !isSingleSlotProduct)) && (
              <div className="overflow-hidden rounded-2xl border border-[#EAE8E5] bg-[#FAF9F7]">
                <button
                  type="button"
                  onClick={() => setShowExtraDetails((v) => !v)}
                  aria-expanded={showExtraDetails}
                  className="flex min-h-[52px] w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-[#F3F0EC]"
                >
                  <div>
                    <p className="text-sm font-bold text-[#302D2B]">
                      {isSingleSlotProduct
                        ? 'รายละเอียดเพิ่มเติม (ข้อความรอง · หมายเหตุถึงร้าน)'
                        : 'รายละเอียดเพิ่มเติม (วันเกิด · ข้อความ · สัญลักษณ์ · ชื่อเดือน)'}
                    </p>
                    <p className="text-[11.5px] text-[#78726D]">
                      {fieldValues[footerTitleKey]?.trim() ||
                        (isSingleSlotProduct ? 'แตะเพื่อกรอกเพิ่มเติม (ไม่บังคับ)' : 'FIRST YEAR')}
                      {fieldValues[footerDateKey]?.trim()
                        ? ` · ${fieldValues[footerDateKey].trim()}`
                        : ''}
                    </p>
                  </div>
                  {showExtraDetails ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-[#78726D]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[#78726D]" />
                  )}
                </button>

                {showExtraDetails && (
                  <div className="space-y-5 border-t border-[#EAE8E5] bg-white p-4">
                    {extraFields.map((field) => {
                      const val = fieldValues[field.field_key] ?? '';
                      const isDecoration = field.field_key === decorationFieldKey;
                      const isDate =
                        field.field_key === footerDateKey || field.field_key.includes('date');

                      return (
                        <div key={field.id} className="space-y-2">
                          <div className="flex items-baseline justify-between gap-2">
                            <label
                              htmlFor={`fy-field-${field.field_key}`}
                              className="text-xs font-bold text-[#302D2B] sm:text-sm"
                            >
                              {field.label_th}
                              {field.is_required && <span className="ml-1 text-[#C65137]">*</span>}
                            </label>
                            {field.max_length && field.input_type !== 'select' && (
                              <span className="text-[11px] text-[#78726D] tabular-nums">
                                {val.length}/{field.max_length}
                              </span>
                            )}
                          </div>

                          {isDecoration ? (
                            <SymbolPickerTray
                              selectedValue={val || field.default_value || 'heart'}
                              showNoneOption
                              disabled={readOnly}
                              onSelect={(sym) => onChangeField(field.field_key, sym)}
                            />
                          ) : isDate ? (
                            <CalendarDatePicker
                              id={`fy-field-${field.field_key}`}
                              value={val}
                              disabled={readOnly}
                              onChange={(formatted) => onChangeField(field.field_key, formatted)}
                            />
                          ) : field.input_type === 'textarea' ? (
                            <textarea
                              id={`fy-field-${field.field_key}`}
                              rows={3}
                              disabled={readOnly}
                              maxLength={field.max_length ?? 500}
                              value={val}
                              onChange={(e) => onChangeField(field.field_key, e.target.value)}
                              placeholder="ฝากข้อความเพิ่มเติมถึงทีมออกแบบ (ถ้ามี)"
                              className="input-minimal resize-none bg-white text-sm"
                            />
                          ) : (
                            <input
                              id={`fy-field-${field.field_key}`}
                              type="text"
                              disabled={readOnly}
                              maxLength={field.max_length ?? undefined}
                              value={val}
                              onChange={(e) => {
                                setStep2Error(null);
                                onChangeField(field.field_key, e.target.value);
                              }}
                              placeholder={field.default_value ?? ''}
                              className="input-minimal bg-white text-sm"
                            />
                          )}
                        </div>
                      );
                    })}

                    {/* Editable Month/Slot Labels (only when allowEditSlotLabels is enabled) */}
                    {features.allowEditSlotLabels && !isSingleSlotProduct && (
                      <SlotLabelEditor
                        slots={slots}
                        fieldValues={fieldValues}
                        readOnly={readOnly}
                        onChangeField={onChangeField}
                        onChangeFieldsBatch={onChangeFieldsBatch}
                      />
                    )}
                  </div>
                )}
              </div>
              )}

              {/* Desktop Step 2 Footer */}
              <div className="hidden items-center justify-between gap-2 border-t border-[#EAE8E5] pt-4 lg:flex">
                <button
                  type="button"
                  onClick={() => goToStep(1)}
                  className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-5 text-sm font-semibold text-[#302D2B] hover:bg-[#F7F6F4]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  ย้อนกลับ
                </button>
                <button
                  type="button"
                  onClick={handleNextFromStep2}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-semibold text-white shadow-sm hover:bg-[#AE422A]"
                >
                  <span>
                    {bundleItemMode
                      ? `เสร็จสิ้นชิ้นที่ ${bundleItemMode.itemIndex} · กลับหน้ารวม`
                      : returnedFromReview
                        ? 'กลับหน้าตรวจสอบ'
                        : 'ถัดไป: กรอกที่อยู่'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* =================================================================
              STEP 3: ที่อยู่จัดส่ง (No demo fill button on real orders!)
             ================================================================= */}
          {step === 3 && (
            <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm sm:p-5 space-y-4">
              <div className="flex items-start gap-2.5 border-b border-[#EAE8E5] pb-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF6F4] text-[#C65137]">
                  <MapPin className="h-5 w-5" />
                </span>
                <div>
                  <h1 className="text-lg font-bold text-[#302D2B]">3. ที่อยู่จัดส่งพัสดุ</h1>
                  <p className="mt-0.5 text-xs text-[#78726D] sm:text-sm">
                    กรอกชื่อผู้รับ เบอร์โทร และที่อยู่จัดส่ง (แยกจากชื่อน้องที่พิมพ์บนกรอบค่ะ)
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {/* ชื่อผู้รับ */}
                <div>
                  <label
                    htmlFor="fy-field-shipping_name"
                    className="mb-1.5 block text-sm font-bold text-[#302D2B]"
                  >
                    ชื่อ-นามสกุลผู้รับ <span className="text-[#C65137]">*</span>
                  </label>
                  <input
                    id="fy-field-shipping_name"
                    type="text"
                    autoComplete="name"
                    disabled={readOnly}
                    maxLength={100}
                    value={fieldValues.shipping_name ?? ''}
                    onChange={(e) => {
                      setShippingErrors((p) => ({ ...p, shipping_name: undefined }));
                      onChangeField('shipping_name', e.target.value);
                    }}
                    placeholder="เช่น คุณสมหญิง ใจดี"
                    className={`input-minimal min-h-[48px] bg-white text-base ${
                      shippingErrors.shipping_name ? 'border-rose-400 focus:border-rose-500' : ''
                    }`}
                  />
                  {shippingErrors.shipping_name && (
                    <p className="mt-1.5 text-xs font-semibold text-rose-700">
                      {shippingErrors.shipping_name}
                    </p>
                  )}
                </div>

                {/* เบอร์โทร (type=tel preserves leading zero, supports hyphens/spaces/paste) */}
                <div>
                  <label
                    htmlFor="fy-field-shipping_phone"
                    className="mb-1.5 block text-sm font-bold text-[#302D2B]"
                  >
                    เบอร์โทรศัพท์ <span className="text-[#C65137]">*</span>
                  </label>
                  <input
                    id="fy-field-shipping_phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    disabled={readOnly}
                    maxLength={30}
                    value={fieldValues.shipping_phone ?? ''}
                    onChange={(e) => {
                      setShippingErrors((p) => ({ ...p, shipping_phone: undefined }));
                      onChangeField('shipping_phone', e.target.value);
                    }}
                    placeholder="เช่น 081-234-5678"
                    className={`input-minimal min-h-[48px] bg-white text-base ${
                      shippingErrors.shipping_phone ? 'border-rose-400 focus:border-rose-500' : ''
                    }`}
                  />
                  {shippingErrors.shipping_phone ? (
                    <p className="mt-1.5 text-xs font-semibold text-rose-700">
                      {shippingErrors.shipping_phone}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11.5px] text-[#78726D]">
                      พิมพ์หรือวางจากแชทได้เลย ระบบรักษาเลข 0 นำหน้าให้อัตโนมัติค่ะ
                    </p>
                  )}
                </div>

                {/* ที่อยู่จัดส่ง */}
                <div>
                  <label
                    htmlFor="fy-field-shipping_address"
                    className="mb-1.5 block text-sm font-bold text-[#302D2B]"
                  >
                    ที่อยู่จัดส่ง (พร้อมรหัสไปรษณีย์ 5 หลัก) <span className="text-[#C65137]">*</span>
                  </label>
                  <textarea
                    id="fy-field-shipping_address"
                    rows={4}
                    autoComplete="street-address"
                    disabled={readOnly}
                    maxLength={500}
                    value={fieldValues.shipping_address ?? ''}
                    onChange={(e) => {
                      setShippingErrors((p) => ({ ...p, shipping_address: undefined }));
                      onChangeField('shipping_address', e.target.value);
                    }}
                    placeholder="บ้านเลขที่ / หมู่บ้าน / ถนน / แขวง-ตำบล / เขต-อำเภอ / จังหวัด / รหัสไปรษณีย์ 5 หลัก"
                    className={`input-minimal resize-y bg-white text-base leading-relaxed ${
                      shippingErrors.shipping_address ? 'border-rose-400 focus:border-rose-500' : ''
                    }`}
                  />
                  {shippingErrors.shipping_address && (
                    <p className="mt-1.5 text-xs font-semibold text-rose-700">
                      {shippingErrors.shipping_address}
                    </p>
                  )}
                </div>
              </div>

              {/* Desktop Step 3 Footer */}
              <div className="hidden items-center justify-between gap-2 border-t border-[#EAE8E5] pt-4 lg:flex">
                <button
                  type="button"
                  onClick={() => goToStep(2)}
                  className="inline-flex min-h-[46px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-5 text-sm font-semibold text-[#302D2B] hover:bg-[#F7F6F4]"
                >
                  <ArrowLeft className="h-4 w-4" />
                  ย้อนกลับ
                </button>
                <button
                  type="button"
                  onClick={handleNextFromStep3}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-semibold text-white shadow-sm hover:bg-[#AE422A]"
                >
                  <span>ถัดไป: ตรวจสอบข้อมูล</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* =================================================================
              STEP 4: ตรวจสอบและยืนยัน
             ================================================================= */}
          {step === 4 && (
            <div className="space-y-4">
              {/* Mobile expandable frame preview on Step 4 */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm lg:hidden">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#302D2B]">
                    ตัวอย่างกรอบ ({savedUploadCount}/{totalSlotCount} รูป)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowZoomModal(true)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#EAE8E5] px-2.5 py-1 text-xs font-semibold text-[#302D2B]"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    ขยายดู
                  </button>
                </div>
                {renderFramePreview({ compact: true })}
              </div>

              {/* Section 1: Photos Review */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#302D2B]">
                    1. รูปภาพ ({savedUploadCount}/{totalSlotCount} ช่อง)
                  </h2>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => goToStep(1, true)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไขรูป
                    </button>
                  )}
                </div>

                {missingSlots.length === 0 ? (
                  <p className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5F6ED] px-3 py-2 text-xs font-semibold text-[#146145]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    อัปโหลดและบันทึกครบทั้ง {totalSlotCount} ช่องแล้วค่ะ
                  </p>
                ) : (
                  <div className="rounded-xl border border-[#F4DFB3] bg-[#FDF3DD]/80 p-3 text-xs text-[#835611]">
                    <p className="font-semibold">
                      ยังขาดอีก {missingSlots.length} ช่อง:
                    </p>
                    <p className="mt-1 leading-relaxed">
                      {missingSlots
                        .map((s) =>
                          isCenterHeroSlot(s)
                            ? 'รูปหลักตรงกลาง'
                            : getResolvedSlotLabel(s, fieldValues),
                        )
                        .join(' · ')}
                    </p>
                  </div>
                )}
              </div>

              {/* Section 2: Frame Details & Spelling Check */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-[#EAE8E5] pb-2.5">
                  <h2 className="text-sm font-bold text-[#302D2B]">
                    2. ตัวสะกดและรายละเอียดกรอบ
                  </h2>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => goToStep(2, true)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไข
                    </button>
                  )}
                </div>

                {/* Highlighted Name / Caption on Frame for easy spellcheck */}
                {features.allowText && (primaryNameField || fieldValues.frame_caption?.trim()) && (
                  <div className="rounded-xl bg-[#FAF9F7] px-3.5 py-2.5">
                    <p className="text-[11px] font-medium text-[#78726D]">
                      {primaryNameField
                        ? primaryNameField.field_key === 'child_name'
                          ? 'ชื่อที่จะพิมพ์บนกรอบ (กรุณาตรวจตัวสะกด)'
                          : primaryNameField.label_th
                        : 'ข้อความบนรูป / กรอบ'}
                    </p>
                    <p className="mt-0.5 text-lg font-bold text-[#302D2B]">
                      {(primaryNameField
                        ? fieldValues[primaryNameField.field_key]
                        : fieldValues.frame_caption
                      )?.trim() || (
                        <span className="text-sm font-normal text-[#78726D]">
                          {primaryNameField?.is_required ? 'ยังไม่ได้กรอก' : 'ไม่ใส่ข้อความ'}
                        </span>
                      )}
                    </p>
                  </div>
                )}

                <dl className="divide-y divide-[#EAE8E5] text-xs sm:text-sm">
                  {variants.map((v) => {
                    const val = selectedVariant[v.key] ?? v.default ?? '';
                    const opt = v.options.find((o) => o.value === val);
                    return (
                      <div key={v.key} className="flex justify-between gap-3 py-2">
                        <dt className="text-[#78726D]">{v.label}</dt>
                        <dd className="text-right font-semibold text-[#302D2B]">
                          {opt?.label ?? val ?? '-'}
                        </dd>
                      </div>
                    );
                  })}
                  {features.allowBackgroundColor && (
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-[#78726D]">สีพื้นหลัง</dt>
                      <dd className="text-right font-semibold text-[#302D2B]">
                        {currentBgToneLabel}
                      </dd>
                    </div>
                  )}
                  {extraFields.map((f) => {
                    const val = (fieldValues[f.field_key] ?? '').trim();
                    if (!val) return null;
                    return (
                      <div key={f.id} className="flex justify-between gap-3 py-2">
                        <dt className="text-[#78726D]">{f.label_th}</dt>
                        <dd className="max-w-[60%] whitespace-pre-wrap text-right font-semibold text-[#302D2B]">
                          {val === 'heart' ? '♡ หัวใจ' : val === 'none' ? 'ไม่ใส่' : val}
                        </dd>
                      </div>
                    );
                  })}
                  {(() => {
                    const modified = getModifiedSlotLabels(slots, fieldValues);
                    if (modified.length === 0) return null;
                    return (
                      <div className="flex justify-between gap-3 py-2">
                        <dt className="text-[#78726D]">ป้ายชื่อเดือนที่ปรับแต่ง</dt>
                        <dd className="text-right font-semibold text-[#C65137]">
                          แก้ไข {modified.length} ช่อง
                        </dd>
                      </div>
                    );
                  })()}
                </dl>
              </div>

              {/* Section 3: Shipping Address Review */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b border-[#EAE8E5] pb-2.5">
                  <h2 className="text-sm font-bold text-[#302D2B]">3. ข้อมูลจัดส่งพัสดุ</h2>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => goToStep(3, true)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-xs font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      แก้ไข
                    </button>
                  )}
                </div>

                {fieldValues.shipping_name ||
                fieldValues.shipping_phone ||
                fieldValues.shipping_address ? (
                  <dl className="divide-y divide-[#EAE8E5] text-xs sm:text-sm">
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-[#78726D]">ชื่อผู้รับ</dt>
                      <dd className="text-right font-semibold text-[#302D2B]">
                        {fieldValues.shipping_name || '-'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-[#78726D]">เบอร์โทร</dt>
                      <dd className="text-right font-semibold text-[#302D2B]">
                        {fieldValues.shipping_phone || '-'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3 py-2">
                      <dt className="text-[#78726D]">ที่อยู่</dt>
                      <dd className="max-w-[65%] whitespace-pre-wrap text-right font-medium text-[#302D2B]">
                        {fieldValues.shipping_address || '-'}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs font-medium text-rose-700">
                    ยังไม่ได้กรอกที่อยู่จัดส่ง กรุณากด “แก้ไข” เพื่อกรอกข้อมูลจัดส่งค่ะ
                  </p>
                )}
              </div>

              {/* Price Summary (strictly real product basePrice + real variant delta) */}
              {priceBreakdown.delta !== 0 && (
                <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2 text-xs sm:text-sm">
                  <h2 className="font-bold text-[#302D2B]">สรุปราคาตามตัวเลือกสินค้า</h2>
                  <div className="flex justify-between text-[#5A544F]">
                    <span>ราคาสินค้าตั้งต้น</span>
                    <span className="tabular-nums">฿{priceBreakdown.base.toLocaleString('th-TH')}</span>
                  </div>
                  {priceBreakdown.deltaItems.map((it) => (
                    <div key={it.label} className="flex justify-between text-[#5A544F]">
                      <span>{it.label}</span>
                      <span className="tabular-nums">
                        {it.amount > 0 ? `+฿${it.amount}` : `-฿${Math.abs(it.amount)}`}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-[#EAE8E5] pt-2 text-base font-bold text-[#302D2B]">
                    <span>ราคารวมตัวเลือก</span>
                    <span className="text-[#C65137] tabular-nums">
                      ฿{priceBreakdown.total.toLocaleString('th-TH')}
                    </span>
                  </div>
                </div>
              )}

              {/* Submit Error + Safe Network Recovery */}
              {submitError && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 space-y-2.5">
                  <p className="font-semibold">{submitError}</p>
                  {onRefreshOrder && (
                    <button
                      type="button"
                      disabled={refreshingBeforeRetry}
                      onClick={async () => {
                        setRefreshingBeforeRetry(true);
                        try {
                          await onRefreshOrder();
                        } finally {
                          setRefreshingBeforeRetry(false);
                        }
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-rose-800 ring-1 ring-rose-300 hover:bg-rose-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${refreshingBeforeRetry ? 'animate-spin' : ''}`}
                      />
                      ตรวจสอบสถานะล่าสุดก่อนลองใหม่
                    </button>
                  )}
                </div>
              )}

              {/* Final Submit Action Card */}
              {!readOnly && (
                <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 shadow-sm space-y-2.5">
                  <button
                    type="button"
                    disabled={submitting || Boolean(batchProgress) || savedUploadCount === 0}
                    onClick={handleTriggerFinalSubmit}
                    className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-[#C65137] px-5 text-base font-bold text-white shadow-md transition hover:bg-[#AE422A] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-5 w-5 animate-spin" />
                        กำลังยืนยันส่งรูปให้ร้าน...
                      </>
                    ) : (
                      <>
                        <Send className="h-5 w-5" />
                        ยืนยันส่งรูปให้ร้าน
                      </>
                    )}
                  </button>
                  <p className="text-center text-xs text-[#78726D]">
                    เมื่อร้านได้รับรูปแล้ว ทีมงานจะไดคัทและส่งแบบให้ตรวจทางแชทก่อนพิมพ์ค่ะ
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          MOBILE STICKY BOTTOM ACTION BAR (Safe-area aware)
         ===================================================================== */}
      {mobileBar && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#EAE8E5] bg-white/95 px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(48,45,43,0.08)] backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
            {mobileBar.secondaryLabel && mobileBar.onSecondary ? (
              <button
                type="button"
                onClick={mobileBar.onSecondary}
                className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-3.5 text-xs font-semibold text-[#302D2B] active:scale-[0.97]"
              >
                {mobileBar.secondaryLabel}
              </button>
            ) : (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#302D2B] tabular-nums">
                  {mobileBar.statusTop}
                </p>
                <p className="truncate text-[11.5px] text-[#78726D]">{mobileBar.statusSub}</p>
              </div>
            )}

            <button
              type="button"
              disabled={mobileBar.disabled}
              onClick={mobileBar.onPrimary}
              className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-4 text-sm font-bold text-white shadow-sm transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial sm:min-w-[170px] ${
                mobileBar.primaryTone === 'emerald'
                  ? 'bg-[#1E7E52] hover:bg-[#176441]'
                  : 'bg-[#C65137] hover:bg-[#AE422A]'
              }`}
            >
              <span>{mobileBar.primaryLabel}</span>
              {mobileBar.primaryTone === 'coral' && step < 4 && <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: 12-PHOTO PLACEMENT CHOICE (Hero empty + 12 files picked)
         ===================================================================== */}
      {pendingTwelveChoice && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setPendingTwelveChoice(null)}
          role="dialog"
          aria-modal="true"
          aria-label="เลือกตำแหน่งเริ่มต้นสำหรับ 12 รูป"
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex justify-center">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF6F4] px-3 py-1 text-xs font-bold text-[#C65137]">
                <Sparkles className="h-3.5 w-3.5" />
                คุณเลือกมา 12 รูป (รูปหลักยังว่างอยู่)
              </span>
            </div>
            <h3 className="text-center text-lg font-bold text-[#302D2B]">
              ต้องการเริ่มวางรูปที่ช่องไหนคะ?
            </h3>
            <p className="mt-1.5 text-center text-xs leading-relaxed text-[#78726D]">
              กรอบ 12 เดือนมีรูปหลัก 1 รูป + รูปเดือนที่ 1–12 อีก 12 รูป เลือกจุดเริ่มต้นที่ต้องการได้เลยค่ะ
            </p>
            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={() => handleConfirmTwelveStart('months_first')}
                className="flex min-h-[52px] w-full flex-col items-center justify-center rounded-2xl bg-[#1E7E52] px-4 py-2.5 text-white shadow-sm hover:bg-[#176441]"
              >
                <span className="text-sm font-bold">เริ่มเดือนที่ 1 (แนะนำ)</span>
                <span className="text-[11px] opacity-90">
                  ใส่เดือนที่ 1–12 ให้ครบ แล้วค่อยเลือกรูปหลักตรงกลางทีหลัง
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleConfirmTwelveStart('hero_first')}
                className="flex min-h-[52px] w-full flex-col items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 py-2.5 text-[#302D2B] hover:bg-[#FAF9F7]"
              >
                <span className="text-sm font-bold">เริ่มที่รูปหลักตรงกลาง</span>
                <span className="text-[11px] text-[#78726D]">
                  รูปแรกเป็นรูปหลัก อีก 11 รูปเป็นเดือน 1–11 (เหลือช่องสุดท้าย)
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPendingTwelveChoice(null)}
                className="flex min-h-[44px] w-full items-center justify-center text-sm font-medium text-[#78726D]"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: OVER-SELECTION GUARD (Never overwrite existing photos!)
         ===================================================================== */}
      {pendingOverSelect && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setPendingOverSelect(null)}
          role="dialog"
          aria-modal="true"
          aria-label="จำนวนรูปที่เลือกเกินช่องว่าง"
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF3DD] text-[#835611]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h3 className="text-center text-base font-bold text-[#302D2B]">
              คุณเลือกมา {pendingOverSelect.files.length} รูป แต่เหลือช่องว่าง{' '}
              {pendingOverSelect.emptySlots.length} ช่องค่ะ
            </h3>
            <p className="mt-2 text-center text-xs leading-relaxed text-[#78726D]">
              ระบบจะเก็บรูปเดิมที่ใส่ไว้แล้วทั้งหมด ({savedUploadCount} รูป) โดยไม่เขียนทับค่ะ
              หากต้องการเปลี่ยนรูปเดิม สามารถแตะที่ช่องรูปนั้นโดยตรงได้เลยนะคะ
            </p>
            <div className="mt-5 space-y-2.5">
              {pendingOverSelect.emptySlots.length > 0 && (
                <button
                  type="button"
                  onClick={handleAcceptOverSelectFillEmpty}
                  className="flex min-h-[50px] w-full items-center justify-center rounded-2xl bg-[#1E7E52] px-4 text-sm font-bold text-white hover:bg-[#176441]"
                >
                  ใส่เฉพาะ {pendingOverSelect.emptySlots.length} รูปแรกลงช่องว่าง (เริ่มที่{' '}
                  {getResolvedSlotLabel(pendingOverSelect.emptySlots[0], fieldValues)})
                </button>
              )}
              <button
                type="button"
                onClick={() => setPendingOverSelect(null)}
                className="flex min-h-[46px] w-full items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B]"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: CLEAR ALL PHOTOS CONFIRMATION (Preserves text & address!)
         ===================================================================== */}
      {showClearConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={clearingAll ? undefined : () => setShowClearConfirm(false)}
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันการล้างรูปทั้งหมด"
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-[#302D2B]">
              ยืนยันล้างรูปภาพทั้ง {savedUploadCount} รูปใช่ไหมคะ?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#78726D]">
              รูปทั้งหมดจะถูกลบออกจากกรอบเพื่อให้เริ่มเลือกใหม่ แต่ข้อความบนกรอบ สีที่เลือก
              และที่อยู่จัดส่งที่คุณกรอกไว้จะยังอยู่ครบค่ะ
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setShowClearConfirm(false)}
                className="flex min-h-[46px] flex-1 items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B]"
              >
                ยกเลิก (เก็บรูปไว้)
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => void handleConfirmClearAll()}
                className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-55"
              >
                {clearingAll ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'ยืนยันล้างรูปทั้งหมด'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 4: EXPANDABLE FULLSCREEN FRAME PREVIEW
         ===================================================================== */}
      {showZoomModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#302D2B]/75 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setShowZoomModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="ขยายดูตัวอย่างกรอบ"
        >
          <div
            className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#302D2B]">ตัวอย่าง {product.name}</h3>
                <p className="text-xs text-[#78726D]">
                  ภาพจำลองเบื้องต้น · ทีมงานจะไดคัทและส่งแบบจริงให้ตรวจทางแชทก่อนพิมพ์
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowZoomModal(false)}
                aria-label="ปิดหน้าต่างขยาย"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F5F3F0] text-[#302D2B]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SlotGrid
              product={product}
              slots={slots}
              uploadsBySlotId={uploadsBySlotId}
              duplicateHashes={duplicateHashes}
              fieldValues={fieldValues}
              selectedVariant={selectedVariant}
              readOnly
              swapSourceSlotId={null}
              onSelectSlot={() => {}}
              showSampleGuideWhenEmpty={savedUploadCount === 0}
            />
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 5: INCOMPLETE SLOTS CONFIRMATION BEFORE SUBMIT
         ===================================================================== */}
      {incompleteConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={submitting ? undefined : () => setIncompleteConfirmOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="ยืนยันส่งรูปไม่ครบ 13 ช่อง"
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF3DD] text-[#835611]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h3 className="text-center text-base font-bold text-[#302D2B]">
              อัปโหลดแล้ว {savedUploadCount}/{totalSlotCount} ช่อง (ยังขาด {missingSlots.length} ช่อง)
            </h3>
            <p className="mt-2 text-center text-xs leading-relaxed text-[#78726D]">
              แนะนำให้ใส่ให้ครบทั้ง {totalSlotCount} ช่องก่อนกดส่งค่ะ หรือหากต้องการส่งเท่าที่มีก่อนแล้วส่งเพิ่มทางแชท
              สามารถยืนยันได้เลย
            </p>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setIncompleteConfirmOpen(false);
                  goToStep(1, true);
                }}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-2xl border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B]"
              >
                กลับไปใส่รูปเพิ่ม
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setIncompleteConfirmOpen(false);
                  onConfirmSubmit(true);
                }}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-2xl bg-[#C65137] px-4 text-sm font-bold text-white hover:bg-[#AE422A] disabled:opacity-55"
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
