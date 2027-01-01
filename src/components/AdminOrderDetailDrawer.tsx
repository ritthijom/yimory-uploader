import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Send,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  adminConfirmSlotUpload,
  adminDeleteSlotUpload,
  adminRequestSlotUploadUrls,
  confirmAdminProofUpload,
  deleteAdminOrder,
  fetchAdminOrderDetail,
  patchAdminOrder,
  requestAdminProofUploadUrl,
} from '../lib/api';
import { loadBillSettings } from '../lib/bill';
import {
  extractOrderRecordEconomics,
  toEconomicsFieldValues,
  type OrderPaymentMethod,
} from '../lib/economics';
import {
  getFrameImageStyle,
  isCropModified,
  resolveFrameTransform,
} from '../lib/frameCrop';
import {
  createWatermarkedProofBlob,
  LOW_RES_THRESHOLD_PX,
  processImageForUpload,
  uploadBlobToPresignedUrl,
} from '../lib/imageUtils';
import { calculateFrame4x6Summary, isUnlimitedPairProduct } from '../lib/pairPricing';
import {
  getEditableLabelSlots,
  getModifiedSlotLabels,
  getResolvedSlotLabel,
} from '../lib/slotLabels';
import {
  buildShippedNotifyMessage,
  COURIER_OPTIONS,
  getTrackingUrl,
} from '../lib/tracking';
import {
  ORDER_STATUS_META,
  type CustomerOrderPayload,
  type OrderStatus,
  type OrderUpload,
  type ProductSlot,
} from '../types/domain';
import { getShortProductName, ProductSymbolIcon } from './ProductSymbolIcon';
import { SlotGrid } from './SlotGrid';
import { StatusBadge } from './StatusBadge';
import { WarmSelect } from './WarmSelect';

const ALL_STATUSES: OrderStatus[] = [
  'PENDING_PAYMENT',
  'PENDING_UPLOAD',
  'SUBMITTED',
  'DRAFTING',
  'WAITING_APPROVAL',
  'APPROVED',
  'PRINTING',
  'SHIPPED',
  'CANCELLED',
];

function formatDate(iso?: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleDateString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface AdminOrderDetailDrawerProps {
  jwt: string;
  orderCode: string;
  uploadLinkPath?: string | null;
  exporting: boolean;
  exportProgress: string;
  updatingStatus: boolean;
  onClose: () => void;
  onCopyUploadLink?: () => Promise<void>;
  onStatusChange: (orderCode: string, nextStatus: OrderStatus) => Promise<void>;
  onExportZip: (orderCode: string) => Promise<void>;
  onDeleted: (orderCode: string, mode: 'files_only' | 'full') => void;
  onEconomicsUpdated?: (orderCode: string, mergedFieldValues: Record<string, string>) => void;
  onUploadsChanged?: (orderCode: string, nextUploadCount: number) => void;
  onRequestEdit?: () => void;
}

export function AdminOrderDetailDrawer({
  jwt,
  orderCode,
  uploadLinkPath,
  exporting,
  exportProgress,
  updatingStatus,
  onClose,
  onCopyUploadLink,
  onStatusChange,
  onExportZip,
  onDeleted,
  onEconomicsUpdated,
  onUploadsChanged,
  onRequestEdit,
}: AdminOrderDetailDrawerProps) {
  const [activeCode, setActiveCode] = useState(orderCode);
  const [detail, setDetail] = useState<CustomerOrderPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedShipping, setCopiedShipping] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedTrackingOnly, setCopiedTrackingOnly] = useState(false);

  // Collapsible shipping section (collapsed by default per spec)
  const [shippingExpanded, setShippingExpanded] = useState(false);
  const shippingSectionRef = useRef<HTMLDivElement | null>(null);
  const trackingInputRef = useRef<HTMLInputElement | null>(null);
  const proofSectionRef = useRef<HTMLDivElement | null>(null);

  // Tracking number state
  const [carrier, setCarrier] = useState('flash');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [savingTracking, setSavingTracking] = useState(false);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [copiedTrackingMsg, setCopiedTrackingMsg] = useState(false);

  // Double-tap guard for quick status transitions
  const [quickStatusBusy, setQuickStatusBusy] = useState(false);
  const [confirmAdminSubmitNoPhotos, setConfirmAdminSubmitNoPhotos] = useState(false);

  // Phase 2: Proof upload state
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const [applyWatermark, setApplyWatermark] = useState(true);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);

  // Admin delete state (R2 cleanup / full order delete)
  const [deleteModeConfirm, setDeleteModeConfirm] = useState<'files_only' | 'full' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Order economics editor (lightweight revenue tracking)
  const [editingEcon, setEditingEcon] = useState(false);
  const [econSubtotal, setEconSubtotal] = useState<number>(0);
  const [econShipping, setEconShipping] = useState<number>(0);
  const [econDiscount, setEconDiscount] = useState<number>(0);
  const [econCodFee, setEconCodFee] = useState<number>(0);
  const [econPaymentMethod, setEconPaymentMethod] = useState<OrderPaymentMethod>('TRANSFER');
  const [savingEcon, setSavingEcon] = useState(false);

  // Admin-for-customer: Inline Shipping Editor
  const [editingShipping, setEditingShipping] = useState(false);
  const [shipNameDraft, setShipNameDraft] = useState('');
  const [shipPhoneDraft, setShipPhoneDraft] = useState('');
  const [shipAddressDraft, setShipAddressDraft] = useState('');
  const [savingShipping, setSavingShipping] = useState(false);

  // Admin-for-customer: Inline Variants & Custom Fields Editor
  const [editingCustomerData, setEditingCustomerData] = useState(false);
  const [variantDraft, setVariantDraft] = useState<Record<string, string>>({});
  const [fieldsDraft, setFieldsDraft] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState('');
  const [savingCustomerData, setSavingCustomerData] = useState(false);

  // Admin-for-customer: Direct Photo Upload / Replace / Delete
  const adminMultiPhotoRef = useRef<HTMLInputElement | null>(null);
  const adminSlotPhotoRef = useRef<HTMLInputElement | null>(null);
  const [targetUploadSlot, setTargetUploadSlot] = useState<ProductSlot | null>(null);
  const [adminUploadProgress, setAdminUploadProgress] = useState<string | null>(null);
  const [adminUploadError, setAdminUploadError] = useState<string | null>(null);
  const [deletingSlotId, setDeletingSlotId] = useState<string | null>(null);

  // Lock background scroll without losing scroll position when closing
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const showSuccessToast = (msg: string) => {
    setActionToast(msg);
    window.setTimeout(() => {
      setActionToast((cur) => (cur === msg ? null : cur));
    }, 3000);
  };

  useEffect(() => {
    setActiveCode(orderCode);
  }, [orderCode]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    if (activeCode === orderCode) {
      setShippingExpanded(false);
    }
    setTrackingError(null);
    setEditingShipping(false);
    setEditingCustomerData(false);
    setAdminUploadError(null);

    fetchAdminOrderDetail(jwt, activeCode)
      .then((data) => {
        if (!cancelled) {
          setDetail(data);
          setCarrier(data.order.field_values?.shipping_carrier || 'flash');
          setTrackingNumber(data.order.field_values?.tracking_number || '');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายละเอียดออเดอร์ได้');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [jwt, activeCode, orderCode]);

  const uploadsBySlotId = useMemo(
    () => new Map((detail?.uploads ?? []).map((u) => [u.slot_id, u])),
    [detail],
  );

  const duplicateHashes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of detail?.uploads ?? []) {
      counts.set(u.file_hash, (counts.get(u.file_hash) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [hash, count] of counts.entries()) {
      if (count > 1) dups.add(hash);
    }
    return dups;
  }, [detail]);

  const handleSafeStatusUpdate = async (next: OrderStatus, toastLabel?: string) => {
    if (updatingStatus || quickStatusBusy) return;
    setQuickStatusBusy(true);
    setError(null);
    try {
      await onStatusChange(orderCode, next);
      const nowIso = new Date().toISOString();
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              order: {
                ...prev.order,
                status: next,
                ...(next === 'SUBMITTED' && !prev.order.submitted_at ? { submitted_at: nowIso } : {}),
              },
            }
          : prev,
      );
      setConfirmAdminSubmitNoPhotos(false);
      showSuccessToast(toastLabel ?? `เปลี่ยนสถานะเป็น “${ORDER_STATUS_META[next].label}” แล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setQuickStatusBusy(false);
    }
  };

  const handleAdminSubmitOnBehalf = () => {
    if (updatingStatus || quickStatusBusy) return;
    if (totalExportUploads === 0 && !confirmAdminSubmitNoPhotos) {
      setConfirmAdminSubmitNoPhotos(true);
      return;
    }
    void handleSafeStatusUpdate(
      'SUBMITTED',
      'ยืนยันส่งออเดอร์แทนลูกค้าเรียบร้อย (เปลี่ยนเป็น “ส่งรูปแล้ว”)',
    );
  };

  const handleCopyTextForDesigner = async () => {
    if (!detail) return;
    const { order, product, fields } = detail;
    const lines: string[] = [`Order: ${order.order_code} (${product.name})`];

    if (isUnlimitedPairProduct(product)) {
      const s = calculateFrame4x6Summary(detail.uploads.length, product);
      lines.push(
        `จำนวนรูป: ${detail.uploads.length} รูป (${s.billablePairs} คู่ / ${s.billableFrames} กรอบ • ราคาโปร ฿${s.promoPrice.toLocaleString('th-TH')})`,
      );
      for (const slot of detail.slots) {
        const u = uploadsBySlotId.get(slot.id);
        if (!u) continue;
        const t = resolveFrameTransform(slot.slot_key, order.field_values ?? {}, u);
        const cropNote = isCropModified(t)
          ? ` [ซูม ${Math.round(t.zoom * 100)}%, เลื่อน X:${t.panX} Y:${t.panY}]`
          : '';
        lines.push(
          `- ${slot.label_display}: ${t.orientation === 'landscape' ? 'แนวนอน (6×4)' : 'แนวตั้ง (4×6)'}${cropNote}`,
        );
      }
    }

    for (const v of product.variants ?? []) {
      const val = order.selected_variant?.[v.key];
      const opt = v.options?.find((o) => o.value === val);
      lines.push(`${v.label}: ${opt?.label ?? val ?? '-'}`);
    }

    for (const f of fields) {
      const val = (order.field_values?.[f.field_key] ?? '').trim();
      if (val) lines.push(`${f.label_th}: ${val}`);
    }
    if (order.field_values?.frame_orientation) {
      lines.push(
        `แนวกรอบ: ${order.field_values.frame_orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}`,
      );
    }
    if ((order.field_values?.frame_caption ?? '').trim()) {
      lines.push(`ข้อความบนรูป/กรอบ: ${order.field_values.frame_caption.trim()}`);
    }

    const modifiedLabels = getModifiedSlotLabels(detail.slots, order.field_values);
    if (modifiedLabels.length > 0) {
      lines.push('', 'ป้ายชื่อเดือน/ช่องที่ลูกค้าแก้ไข:');
      for (const s of getEditableLabelSlots(detail.slots)) {
        const resolved = getResolvedSlotLabel(s, order.field_values);
        const marker = resolved !== s.label_display ? ` (เดิม: ${s.label_display})` : '';
        lines.push(`- ช่อง ${String(s.sort_order + 1).padStart(2, '0')}: ${resolved}${marker}`);
      }
    }

    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      window.prompt('คัดลอกข้อมูลสำหรับทีมออกแบบ:', text);
    }
  };

  const handleCopyShipping = async () => {
    if (!detail) return;
    const fv = detail.order.field_values ?? {};
    const lines = [
      fv.shipping_name ? `ชื่อผู้รับ: ${fv.shipping_name}` : '',
      fv.shipping_phone ? `เบอร์โทร: ${fv.shipping_phone}` : '',
      fv.shipping_address ? `ที่อยู่: ${fv.shipping_address}` : '',
    ].filter(Boolean);
    if (lines.length === 0) return;
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShipping(true);
      setTimeout(() => setCopiedShipping(false), 2500);
    } catch {
      window.prompt('คัดลอกชื่อ-ที่อยู่จัดส่ง:', text);
    }
  };

  const handleSaveTracking = async () => {
    const cleanTracking = trackingNumber.trim();
    if (!cleanTracking || savingTracking) return;
    setSavingTracking(true);
    setTrackingError(null);
    setEditingShipping(false);
    setEditingCustomerData(false);
    setAdminUploadError(null);
    try {
      const { order } = await patchAdminOrder(jwt, orderCode, {
        status: 'SHIPPED',
        field_values: {
          shipping_carrier: carrier,
          tracking_number: cleanTracking,
        },
      });
      setDetail((prev) => (prev ? { ...prev, order } : prev));
      await onStatusChange(orderCode, 'SHIPPED');
      showSuccessToast('บันทึกเลขพัสดุและอัปเดตเป็น “จัดส่งแล้ว” เรียบร้อย');
    } catch (err) {
      // Preserve entered carrier + trackingNumber on failure so admin can retry
      setTrackingError(
        err instanceof Error ? err.message : 'บันทึกเลขพัสดุไม่สำเร็จ กรุณาลองอีกครั้ง',
      );
    } finally {
      setSavingTracking(false);
    }
  };

  const handleCopyTrackingOnly = async () => {
    const clean = trackingNumber.trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedTrackingOnly(true);
      setTimeout(() => setCopiedTrackingOnly(false), 2200);
    } catch {
      window.prompt('คัดลอกเลขพัสดุ:', clean);
    }
  };

  const handleCopyShippedMessage = async () => {
    if (!detail || !trackingNumber.trim()) return;
    const msg = buildShippedNotifyMessage({
      orderCode: detail.order.order_code,
      customerName: detail.order.customer_name,
      carrierKey: carrier,
      trackingNumber: trackingNumber.trim(),
    });
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedTrackingMsg(true);
      setTimeout(() => setCopiedTrackingMsg(false), 2500);
    } catch {
      window.prompt('คัดลอกข้อความแจ้งเลขพัสดุ:', msg);
    }
  };

  const handleUploadProof = async (file: File | undefined) => {
    if (!file || uploadingProof) return;
    setProofError(null);
    setUploadingProof(true);
    try {
      let uploadBlob: Blob = file;
      let mimeType = file.type || 'image/jpeg';

      if (applyWatermark) {
        const watermarked = await createWatermarkedProofBlob(file);
        uploadBlob = watermarked.blob;
        mimeType = watermarked.mimeType;
      }

      const presigned = await requestAdminProofUploadUrl(jwt, orderCode, {
        mimeType,
        fileSizeBytes: uploadBlob.size,
      });

      await uploadBlobToPresignedUrl(presigned.uploadUrl, uploadBlob, mimeType);

      const { proof, order } = await confirmAdminProofUpload(jwt, orderCode, {
        version: presigned.version,
        proofKey: presigned.proofKey,
      });

      setDetail((prev) =>
        prev
          ? {
              ...prev,
              order,
              proofs: [proof, ...(prev.proofs ?? [])],
            }
          : prev,
      );
      await onStatusChange(orderCode, 'WAITING_APPROVAL');
      showSuccessToast(`อัปโหลดดราฟต์ v${proof.version} และเปลี่ยนเป็น “รอตรวจแบบ” แล้ว`);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'อัปโหลดดราฟต์ไม่สำเร็จ');
    } finally {
      setUploadingProof(false);
      if (proofInputRef.current) proofInputRef.current.value = '';
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteModeConfirm || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAdminOrder(jwt, orderCode, deleteModeConfirm);
      if (deleteModeConfirm === 'files_only') {
        setDetail((prev) => (prev ? { ...prev, uploads: [], proofs: [] } : prev));
        setDeleteModeConfirm(null);
        onDeleted(orderCode, 'files_only');
        showSuccessToast('ล้างไฟล์รูปบน R2 เรียบร้อยแล้ว');
      } else {
        setDeleteModeConfirm(null);
        onDeleted(orderCode, 'full');
        onClose();
      }
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'ไม่สามารถลบข้อมูลได้');
    } finally {
      setDeleting(false);
    }
  };

  const openShippingAndFocus = () => {
    setShippingExpanded(true);
    window.setTimeout(() => {
      shippingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      trackingInputRef.current?.focus();
    }, 120);
  };

  const handleTriggerCopyLink = async () => {
    if (!onCopyUploadLink) return;
    await onCopyUploadLink();
    setCopiedLink(true);
    showSuccessToast(`คัดลอกลิงก์อัปโหลดของ ${orderCode} แล้ว`);
    setTimeout(() => setCopiedLink(false), 2200);
  };

  const bundleSiblings = detail?.bundle_siblings ?? [];
  const isBundle = bundleSiblings.length >= 2;
  const activeSibling = bundleSiblings.find((s) => s.order_code === activeCode) ?? null;
  const totalExportUploads = isBundle
    ? bundleSiblings.reduce((sum, s) => sum + s.upload_count, 0)
    : (detail?.uploads.length ?? 0);

  const resolvedEcon = useMemo(() => {
    if (!detail) return null;
    return extractOrderRecordEconomics(
      detail.order,
      detail.product,
      detail.uploads.length,
      Math.max(1, bundleSiblings.length),
    );
  }, [detail, bundleSiblings.length]);

  const openEconEditor = () => {
    if (!resolvedEcon) return;
    setEconSubtotal(resolvedEcon.subtotal);
    setEconShipping(resolvedEcon.shippingFee);
    setEconDiscount(resolvedEcon.discount);
    setEconCodFee(resolvedEcon.codFee);
    setEconPaymentMethod(resolvedEcon.paymentMethod);
    setEditingEcon(true);
  };

  const handleSaveEconomics = async () => {
    if (savingEcon) return;
    setSavingEcon(true);
    setError(null);
    try {
      const effectiveCod = econPaymentMethod === 'COD' ? econCodFee : 0;
      const grandTotal = Math.max(0, econSubtotal + econShipping + effectiveCod - econDiscount);
      const econFields = toEconomicsFieldValues({
        subtotal: econSubtotal,
        shippingFee: econShipping,
        discount: econDiscount,
        codFee: effectiveCod,
        grandTotal,
        paymentMethod: econPaymentMethod,
      });
      const { order } = await patchAdminOrder(jwt, orderCode, {
        field_values: econFields,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              order: {
                ...prev.order,
                field_values: { ...(prev.order.field_values ?? {}), ...econFields },
              },
            }
          : prev,
      );
      onEconomicsUpdated?.(orderCode, order.field_values ?? econFields);
      setEditingEcon(false);
      showSuccessToast(`บันทึกยอดขายจริง ฿${grandTotal.toLocaleString('th-TH')} แล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกยอดขายไม่สำเร็จ');
    } finally {
      setSavingEcon(false);
    }
  };

  // --- Admin-for-customer: Shipping editor ---
  const openShippingEditor = () => {
    const fv = detail?.order.field_values ?? {};
    setShipNameDraft(fv.shipping_name ?? '');
    setShipPhoneDraft(fv.shipping_phone ?? '');
    setShipAddressDraft(fv.shipping_address ?? '');
    setShippingExpanded(true);
    setEditingShipping(true);
  };

  const handleSaveCustomerShipping = async () => {
    if (savingShipping) return;
    setSavingShipping(true);
    setError(null);
    try {
      const shipPatch = {
        shipping_name: shipNameDraft.trim(),
        shipping_phone: shipPhoneDraft.trim(),
        shipping_address: shipAddressDraft.trim(),
      };
      const { order } = await patchAdminOrder(jwt, orderCode, {
        field_values: shipPatch,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              order: {
                ...prev.order,
                field_values: { ...(prev.order.field_values ?? {}), ...shipPatch },
              },
            }
          : prev,
      );
      onEconomicsUpdated?.(orderCode, order.field_values ?? shipPatch);
      setEditingShipping(false);
      showSuccessToast('บันทึกชื่อและที่อยู่จัดส่งให้ลูกค้าเรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกที่อยู่จัดส่งไม่สำเร็จ');
    } finally {
      setSavingShipping(false);
    }
  };

  // --- Admin-for-customer: Variants & Custom Fields editor ---
  const openCustomerDataEditor = () => {
    if (!detail) return;
    setVariantDraft({ ...(detail.order.selected_variant ?? {}) });
    setFieldsDraft({ ...(detail.order.field_values ?? {}) });
    setNoteDraft(detail.order.customer_note ?? '');
    setEditingCustomerData(true);
  };

  const handleSaveCustomerData = async () => {
    if (!detail || savingCustomerData) return;
    setSavingCustomerData(true);
    setError(null);
    try {
      const fieldsPatch: Record<string, string> = {};
      for (const f of detail.fields) {
        fieldsPatch[f.field_key] = (fieldsDraft[f.field_key] ?? '').trim();
      }
      if ('frame_caption' in fieldsDraft) {
        fieldsPatch.frame_caption = (fieldsDraft.frame_caption ?? '').trim();
      }
      if (fieldsDraft.frame_orientation) {
        fieldsPatch.frame_orientation = fieldsDraft.frame_orientation;
      }

      const { order } = await patchAdminOrder(jwt, activeCode, {
        selected_variant: variantDraft,
        field_values: fieldsPatch,
        customer_note: noteDraft.trim() || null,
      });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              order: {
                ...prev.order,
                selected_variant: order.selected_variant ?? variantDraft,
                field_values: { ...(prev.order.field_values ?? {}), ...fieldsPatch },
                customer_note: noteDraft.trim() || null,
              },
            }
          : prev,
      );
      setEditingCustomerData(false);
      showSuccessToast('บันทึกตัวเลือกและข้อความให้ลูกค้าเรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกข้อมูลลูกค้าไม่สำเร็จ');
    } finally {
      setSavingCustomerData(false);
    }
  };

  // --- Admin-for-customer: Upload / Replace / Delete slot photos ---
  const uploadSingleFileToSlot = async (
    file: File,
    slot: ProductSlot,
    targetCode: string,
  ): Promise<OrderUpload> => {
    const processed = await processImageForUpload(file);
    const presigned = await adminRequestSlotUploadUrls(jwt, targetCode, {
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
    const { upload } = await adminConfirmSlotUpload(jwt, targetCode, {
      slotId: slot.id,
      originalKey: presigned.originalKey,
      thumbKey: presigned.thumbKey,
      originalFilename: processed.originalFilename,
      fileHash: processed.fileHash,
      mimeType: processed.originalMimeType,
      width: processed.width,
      height: processed.height,
    });
    return upload;
  };

  const applyUpdatedUploadsToState = (nextUploads: OrderUpload[]) => {
    setDetail((prev) => {
      if (!prev) return prev;
      const nextSiblings = prev.bundle_siblings?.map((s) =>
        s.order_code === activeCode ? { ...s, upload_count: nextUploads.length } : s,
      );
      const totalAll = nextSiblings
        ? nextSiblings.reduce((sum, s) => sum + s.upload_count, 0)
        : nextUploads.length;
      onUploadsChanged?.(orderCode, totalAll);
      return {
        ...prev,
        uploads: nextUploads,
        ...(nextSiblings ? { bundle_siblings: nextSiblings } : {}),
      };
    });
  };

  const handleAdminSelectSlotForUpload = (slot: ProductSlot) => {
    if (adminUploadProgress) return;
    setTargetUploadSlot(slot);
    setAdminUploadError(null);
    window.setTimeout(() => adminSlotPhotoRef.current?.click(), 10);
  };

  const handleAdminSingleSlotFile = async (file: File | undefined) => {
    if (!file || !targetUploadSlot || !detail) return;
    setAdminUploadError(null);
    setAdminUploadProgress(`กำลังอัปโหลดรูปเข้าช่อง "${targetUploadSlot.label_display}"...`);
    try {
      const saved = await uploadSingleFileToSlot(file, targetUploadSlot, activeCode);
      const nextUploads = [
        ...detail.uploads.filter((u) => u.slot_id !== saved.slot_id),
        saved,
      ];
      applyUpdatedUploadsToState(nextUploads);
      showSuccessToast(`อัปโหลดรูปเข้าช่อง “${targetUploadSlot.label_display}” เรียบร้อยแล้ว`);
    } catch (err) {
      setAdminUploadError(err instanceof Error ? err.message : 'อัปโหลดรูปไม่สำเร็จ');
    } finally {
      setAdminUploadProgress(null);
      setTargetUploadSlot(null);
      if (adminSlotPhotoRef.current) adminSlotPhotoRef.current.value = '';
    }
  };

  const handleAdminMultiFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !detail) return;
    const files = Array.from(fileList);
    setAdminUploadError(null);

    const occupiedIds = new Set(detail.uploads.map((u) => u.slot_id));
    const emptySlots = detail.slots.filter((s) => !occupiedIds.has(s.id));
    const targetSlots =
      emptySlots.length > 0 ? emptySlots : detail.slots;
    const pairs = files.slice(0, targetSlots.length).map((f, i) => ({
      file: f,
      slot: targetSlots[i],
    }));

    if (pairs.length === 0) {
      setAdminUploadError('ไม่มีช่องรูปว่างสำหรับอัปโหลด');
      return;
    }

    let workingUploads = [...detail.uploads];
    let okCount = 0;
    try {
      for (let i = 0; i < pairs.length; i++) {
        setAdminUploadProgress(`กำลังอัปโหลดรูป ${i + 1}/${pairs.length}...`);
        const saved = await uploadSingleFileToSlot(pairs[i].file, pairs[i].slot, activeCode);
        workingUploads = [
          ...workingUploads.filter((u) => u.slot_id !== saved.slot_id),
          saved,
        ];
        okCount += 1;
        applyUpdatedUploadsToState(workingUploads);
      }
      showSuccessToast(`อัปโหลดรูปแทนลูกค้าสำเร็จ ${okCount} รูป`);
    } catch (err) {
      setAdminUploadError(
        err instanceof Error
          ? err.message
          : `อัปโหลดสำเร็จ ${okCount}/${pairs.length} รูป กรุณาลองใหม่`,
      );
    } finally {
      setAdminUploadProgress(null);
      if (adminMultiPhotoRef.current) adminMultiPhotoRef.current.value = '';
    }
  };

  const handleAdminDeleteSingleSlot = async (slot: ProductSlot) => {
    if (!detail || deletingSlotId) return;
    setDeletingSlotId(slot.id);
    setAdminUploadError(null);
    try {
      await adminDeleteSlotUpload(jwt, activeCode, slot.id);
      const nextUploads = detail.uploads.filter((u) => u.slot_id !== slot.id);
      applyUpdatedUploadsToState(nextUploads);
      showSuccessToast(`ลบรูปในช่อง “${slot.label_display}” แล้ว`);
    } catch (err) {
      setAdminUploadError(err instanceof Error ? err.message : 'ลบรูปไม่สำเร็จ');
    } finally {
      setDeletingSlotId(null);
    }
  };

  const hasShippingInfo = Boolean(
    detail?.order.field_values?.shipping_name ||
      detail?.order.field_values?.shipping_phone ||
      detail?.order.field_values?.shipping_address,
  );
  const savedTrackingNumber = (detail?.order.field_values?.tracking_number ?? '').trim();
  const latestProof = detail?.proofs?.[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] md:items-stretch md:justify-end"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`รายละเอียดออเดอร์ ${orderCode}`}
    >
      <div
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl md:h-full md:max-h-none md:max-w-2xl md:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Sheet Drag Handle */}
        <div className="flex justify-center pt-2.5 pb-1 md:hidden">
          <div className="h-1 w-10 rounded-full bg-[#DEDBD7]" />
        </div>

        {/* Sticky Top Header: Full customer name + order code + status + 44px close */}
        <div className="flex items-start justify-between gap-3 border-b border-[#EAE8E5] bg-white px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-bold leading-snug text-[#302D2B]">
              {detail ? detail.order.customer_name || 'ไม่ระบุชื่อลูกค้า' : orderCode}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-medium text-[#78726D]">{orderCode}</span>
              {detail && (
                <>
                  <span className="text-[#D4CFC9]">·</span>
                  <span className="rounded bg-[#F5F3F0] px-1.5 py-0.5 text-[11px] font-semibold text-[#5A544F]">
                    {detail.order.channel}
                  </span>
                  <StatusBadge status={detail.order.status} compact />
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onRequestEdit && (
              <button
                type="button"
                onClick={onRequestEdit}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-[#FAF9F7] px-3 text-xs font-semibold text-[#302D2B] transition hover:border-[#C65137]/50 hover:text-[#C65137]"
                aria-label="แก้ไขออเดอร์"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>แก้ไข</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#78726D] transition hover:bg-[#F5F3F0] hover:text-[#302D2B]"
              aria-label="ปิดรายละเอียดออเดอร์"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Server-confirmed Success Toast */}
        {actionToast && (
          <div className="flex items-center gap-2 border-b border-[#C5E9D6] bg-[#E5F6ED] px-5 py-2.5 text-xs font-semibold text-[#146145]">
            <Check className="h-4 w-4 shrink-0" />
            <span>{actionToast}</span>
          </div>
        )}

        {/* Multi-Item Bundle Switcher Strip */}
        {isBundle && (
          <div className="border-b border-[#EAE8E5] bg-[#FAF9F7] px-4 py-2.5 sm:px-5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#C65137]">
                ออเดอร์รวม {bundleSiblings.length} ชิ้นงาน · สลับดูรูปและข้อความแต่ละชิ้น
              </span>
              <span className="text-[11px] font-semibold text-[#78726D] tabular-nums">
                รวม {totalExportUploads} รูป
              </span>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {bundleSiblings.map((sib) => {
                const isActive = sib.order_code === activeCode;
                const progressStr =
                  sib.layout_type === 'unlimited_pairs'
                    ? `${sib.upload_count} รูป`
                    : `${sib.upload_count}/${sib.total_slots}`;
                return (
                  <button
                    key={sib.order_code}
                    type="button"
                    onClick={() => setActiveCode(sib.order_code)}
                    className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                      isActive
                        ? 'border-[#302D2B] bg-[#302D2B] text-white'
                        : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:border-[#C65137]/50'
                    }`}
                  >
                    <span className="opacity-75">ชิ้น {sib.item_index}:</span>
                    <span className="max-w-[140px] truncate">
                      {sib.item_label || getShortProductName(sib.product_name)}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        isActive ? 'bg-white/20 text-white' : 'bg-[#F5F3F0] text-[#5A544F]'
                      }`}
                    >
                      {progressStr}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto bg-[#FAF9F7] px-4 py-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-[#78726D]">
              <Loader2 className="h-5 w-5 animate-spin text-[#C65137]" />
              กำลังโหลดรายละเอียดออเดอร์...
            </div>
          ) : error && !detail ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              {error}
            </div>
          ) : !detail ? (
            <div className="rounded-2xl border border-[#EAE8E5] bg-white p-6 text-center text-sm text-[#78726D]">
              ไม่พบข้อมูลออเดอร์
            </div>
          ) : (
            <div className="space-y-4">
              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  {error}
                </div>
              )}

              {/* 1. Status-Driven Primary Action Card */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {/* รอโอนเงิน -> ยืนยันรับโอนแล้ว หรือ ยืนยันส่งออเดอร์แทนลูกค้า */}
                  {detail.order.status === 'PENDING_PAYMENT' && (
                    <div className="w-full space-y-2.5">
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#FF5500]/35 bg-[#FFF3EC] px-3.5 py-2.5 text-xs font-semibold text-[#C73F00]">
                        <span>ออเดอร์นี้กำลังรอโอนเงินจากลูกค้า</span>
                        <span className="rounded-full bg-[#FF5500] px-2 py-0.5 text-[10px] font-bold text-white">
                          รอโอนเงิน
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={updatingStatus || quickStatusBusy}
                        onClick={() => {
                          const nextTarget: OrderStatus =
                            totalExportUploads > 0 ? 'SUBMITTED' : 'PENDING_UPLOAD';
                          void handleSafeStatusUpdate(
                            nextTarget,
                            nextTarget === 'SUBMITTED'
                              ? 'ยืนยันรับโอนแล้ว · เปลี่ยนเป็น “ส่งรูปแล้ว”'
                              : 'ยืนยันรับโอนแล้ว · เปลี่ยนเป็น “รอส่งรูปภาพ”',
                          );
                        }}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-[#1E7E52] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#176441] active:scale-[0.98] disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                        {totalExportUploads > 0
                          ? 'ยืนยันรับโอนแล้ว → ส่งรูปแล้ว'
                          : 'ยืนยันรับโอนแล้ว → รอส่งรูป'}
                      </button>
                      <button
                        type="button"
                        disabled={updatingStatus || quickStatusBusy}
                        onClick={handleAdminSubmitOnBehalf}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#1E7E52]/40 bg-[#E5F6ED]/70 px-4 text-xs font-bold text-[#146145] transition hover:bg-[#1E7E52] hover:text-white active:scale-[0.98] disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        ยืนยันส่งออเดอร์แทนลูกค้า
                        {totalExportUploads > 0 ? ` (${totalExportUploads} รูป)` : ''}
                      </button>
                    </div>
                  )}

                  {/* รอรูป -> ยืนยันส่งออเดอร์แทนลูกค้า + คัดลอกลิงก์อัปโหลด */}
                  {detail.order.status === 'PENDING_UPLOAD' && (
                    <div className="w-full space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={updatingStatus || quickStatusBusy}
                          onClick={handleAdminSubmitOnBehalf}
                          className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-[#1E7E52] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#176441] active:scale-[0.98] disabled:opacity-50"
                        >
                          <Send className="h-4 w-4" />
                          ยืนยันส่งออเดอร์แทนลูกค้า
                          {totalExportUploads > 0 ? ` (${totalExportUploads} รูป)` : ''}
                        </button>
                        <button
                          type="button"
                          disabled={!uploadLinkPath || !onCopyUploadLink}
                          onClick={() => void handleTriggerCopyLink()}
                          className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {copiedLink ? (
                            <>
                              <Check className="h-4 w-4 text-[#146145]" />
                              คัดลอกแล้ว
                            </>
                          ) : (
                            <>
                              <Link2 className="h-4 w-4 text-[#C65137]" />
                              ลิงก์ลูกค้า
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {confirmAdminSubmitNoPhotos &&
                    (detail.order.status === 'PENDING_UPLOAD' ||
                      detail.order.status === 'PENDING_PAYMENT') && (
                      <div className="mt-1 w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                        <p className="font-semibold">
                          ออเดอร์นี้ยังไม่ได้อัปโหลดรูปภาพในระบบ ยืนยันส่งออเดอร์แทนลูกค้าเลยหรือไม่?
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmAdminSubmitNoPhotos(false)}
                            className="min-h-[36px] rounded-full border border-[#EAE8E5] bg-white px-3.5 text-xs font-semibold text-[#302D2B]"
                          >
                            ยกเลิก
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmAdminSubmitNoPhotos(false);
                              adminMultiPhotoRef.current?.click();
                            }}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#1E7E52]/40 bg-white px-3.5 text-xs font-bold text-[#146145]"
                          >
                            <ImagePlus className="h-3.5 w-3.5" />
                            อัปโหลดรูปก่อน
                          </button>
                          <button
                            type="button"
                            disabled={updatingStatus || quickStatusBusy}
                            onClick={() =>
                              void handleSafeStatusUpdate(
                                'SUBMITTED',
                                'ยืนยันส่งออเดอร์แทนลูกค้าเรียบร้อย (เปลี่ยนเป็น “ส่งรูปแล้ว”)',
                              )
                            }
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#1E7E52] px-4 text-xs font-bold text-white hover:bg-[#176441] disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            ยืนยันส่งออเดอร์เลย
                          </button>
                        </div>
                      </div>
                    )}

                  {/* ส่งรูปแล้ว -> ดาวน์โหลด ZIP + บันทึกเมื่อส่งแบบให้ลูกค้าตรวจแล้ว */}
                  {detail.order.status === 'SUBMITTED' && (
                    <>
                      <button
                        type="button"
                        disabled={totalExportUploads === 0 || exporting}
                        onClick={async () => {
                          await onExportZip(orderCode);
                          setDetail((prev) =>
                            prev && prev.order.status === 'SUBMITTED'
                              ? { ...prev, order: { ...prev.order, status: 'DRAFTING' } }
                              : prev,
                          );
                          showSuccessToast('ดาวน์โหลด ZIP เรียบร้อยแล้ว');
                        }}
                        className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-[#C65137] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {exporting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {exportProgress}
                          </>
                        ) : (
                          <>
                            <Download className="h-4 w-4" />
                            {isBundle
                              ? `ดาวน์โหลด ZIP รวม ${bundleSiblings.length} ชิ้น (${totalExportUploads} รูป)`
                              : `ดาวน์โหลด ZIP (${totalExportUploads} รูป)`}
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={updatingStatus || quickStatusBusy}
                        onClick={() =>
                          void handleSafeStatusUpdate(
                            'WAITING_APPROVAL',
                            'บันทึกเป็น “รอตรวจแบบ” แล้ว',
                          )
                        }
                        className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#DDD3F6] bg-[#F1EDFC] px-4 text-sm font-semibold text-[#624696] transition hover:bg-[#E7E0FA] active:scale-[0.98] disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" />
                        ส่งแบบให้ตรวจแล้ว
                      </button>
                    </>
                  )}

                  {/* กำลังออกแบบ -> อัปโหลดดราฟต์ + ดาวน์โหลด ZIP */}
                  {detail.order.status === 'DRAFTING' && (
                    <>
                      <button
                        type="button"
                        disabled={uploadingProof}
                        onClick={() => proofInputRef.current?.click()}
                        className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-[#C65137] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.98] disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4" />
                        ส่งแบบให้ลูกค้าตรวจ
                      </button>
                      <button
                        type="button"
                        disabled={totalExportUploads === 0 || exporting}
                        onClick={() => void onExportZip(orderCode)}
                        className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4] active:scale-[0.98] disabled:opacity-50"
                      >
                        <Download className="h-4 w-4" />
                        {isBundle ? `ZIP (${totalExportUploads})` : 'ZIP'}
                      </button>
                    </>
                  )}

                  {/* รอตรวจแบบ -> แสดงผลการตรวจแบบ + คำสั่งที่ระบบเดิมอนุญาต */}
                  {detail.order.status === 'WAITING_APPROVAL' && (
                    <div className="w-full space-y-2.5">
                      {latestProof && (
                        <div className="rounded-xl border border-[#DDD3F6] bg-[#F8F6FE] px-3.5 py-2.5 text-xs text-[#4C3678]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">
                              ดราฟต์ล่าสุด v{latestProof.version}
                            </span>
                            <span className="font-semibold">
                              {latestProof.status === 'APPROVED'
                                ? 'ลูกค้ายืนยันแบบแล้ว'
                                : latestProof.status === 'REVISION'
                                  ? 'ลูกค้าขอแก้ไข'
                                  : 'รอลูกค้าตรวจแบบ'}
                            </span>
                          </div>
                          {latestProof.customer_feedback && (
                            <p className="mt-1 whitespace-pre-wrap text-[#302D2B]">
                              “{latestProof.customer_feedback}”
                            </p>
                          )}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={updatingStatus || quickStatusBusy}
                          onClick={() =>
                            void handleSafeStatusUpdate(
                              'PRINTING',
                              'บันทึกเป็น “กำลังผลิต” เรียบร้อย',
                            )
                          }
                          className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#C65137] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.98] disabled:opacity-50"
                        >
                          <Check className="h-4 w-4" />
                          ยืนยันแบบ · เริ่มผลิต
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            proofSectionRef.current?.scrollIntoView({
                              behavior: 'smooth',
                              block: 'center',
                            });
                            proofInputRef.current?.click();
                          }}
                          className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4]"
                        >
                          <Upload className="h-4 w-4" />
                          ส่งแบบใหม่
                        </button>
                      </div>
                    </div>
                  )}

                  {/* ยืนยันแบบแล้ว / กำลังผลิต -> เปิดข้อมูลจัดส่งและบันทึกเลขพัสดุ */}
                  {(detail.order.status === 'APPROVED' ||
                    detail.order.status === 'PRINTING') && (
                    <button
                      type="button"
                      onClick={openShippingAndFocus}
                      className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-[#C65137] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.98]"
                    >
                      <Truck className="h-4 w-4" />
                      เปิดข้อมูลจัดส่งและบันทึกเลขพัสดุ
                    </button>
                  )}

                  {/* จัดส่งแล้ว -> คัดลอกเลขพัสดุ */}
                  {detail.order.status === 'SHIPPED' && (
                    <div className="flex w-full flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!savedTrackingNumber}
                        onClick={() => void handleCopyTrackingOnly()}
                        className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-[#C65137] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.98] disabled:opacity-45"
                      >
                        {copiedTrackingOnly ? (
                          <>
                            <Check className="h-4 w-4" />
                            คัดลอกเลขพัสดุแล้ว
                          </>
                        ) : (
                          <>
                            <Copy className="h-4 w-4" />
                            {savedTrackingNumber
                              ? `คัดลอกเลขพัสดุ (${savedTrackingNumber})`
                              : 'ยังไม่ได้ระบุเลขพัสดุ'}
                          </>
                        )}
                      </button>
                      {savedTrackingNumber ? (
                        <button
                          type="button"
                          onClick={() => void handleCopyShippedMessage()}
                          className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4]"
                        >
                          {copiedTrackingMsg ? (
                            <>
                              <Check className="h-4 w-4 text-[#146145]" />
                              คัดลอกแล้ว
                            </>
                          ) : (
                            'ข้อความแจ้งลูกค้า'
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={openShippingAndFocus}
                          className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] hover:bg-[#F7F6F4]"
                        >
                          เพิ่มเลขพัสดุ
                        </button>
                      )}
                    </div>
                  )}

                  {/* Secondary utility shortcuts always available when relevant */}
                  {detail.order.status !== 'PENDING_UPLOAD' && uploadLinkPath && onCopyUploadLink && (
                    <button
                      type="button"
                      onClick={() => void handleTriggerCopyLink()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-3.5 text-xs font-semibold text-[#5A544F] transition hover:bg-[#F7F6F4]"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#146145]" />
                          คัดลอกแล้ว
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          ลิงก์ลูกค้า
                        </>
                      )}
                    </button>
                  )}

                  {detail.order.status !== 'SUBMITTED' &&
                    detail.order.status !== 'DRAFTING' &&
                    totalExportUploads > 0 && (
                      <button
                        type="button"
                        disabled={exporting}
                        onClick={() => void onExportZip(orderCode)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-3.5 text-xs font-semibold text-[#5A544F] transition hover:bg-[#F7F6F4] disabled:opacity-50"
                      >
                        {exporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                        ZIP ({totalExportUploads})
                      </button>
                    )}
                </div>
              </div>

              {/* 2. Product, Dates, Progress & Status Switcher */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 space-y-4">
                <div className="flex items-start gap-3">
                  <ProductSymbolIcon
                    slug={detail.product.slug}
                    layoutType={detail.product.layout_type}
                    name={detail.product.name}
                    className="h-12 w-12"
                  />
                  <div className="min-w-0 flex-1">
                    {isBundle && activeSibling && (
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[#302D2B] px-1.5 py-0.5 text-[10px] font-bold text-white">
                          ชิ้นที่ {activeSibling.item_index} / {bundleSiblings.length}
                        </span>
                        {activeSibling.item_label && (
                          <span className="rounded-md bg-[#FDF6F4] px-2 py-0.5 text-[10px] font-semibold text-[#C65137]">
                            {activeSibling.item_label}
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-sm font-bold text-[#302D2B]">{detail.product.name}</p>
                    <p className="mt-0.5 text-xs text-[#78726D]">
                      {(detail.product.variants ?? [])
                        .map((v) => {
                          const val = detail.order.selected_variant?.[v.key];
                          const opt = v.options?.find((o) => o.value === val);
                          return opt?.label ?? val;
                        })
                        .filter(Boolean)
                        .join(' · ') || 'มาตรฐาน'}
                      {detail.order.external_ref ? ` · Ref: ${detail.order.external_ref}` : ''}
                    </p>
                  </div>
                </div>

                {/* Dates & Photo Progress */}
                <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#FAF9F7] p-3 text-xs sm:grid-cols-3">
                  <div>
                    <p className="text-[11px] text-[#78726D]">วันเปิดงาน</p>
                    <p className="mt-0.5 inline-flex items-center gap-1 font-semibold text-[#302D2B]">
                      <Calendar className="h-3.5 w-3.5 text-[#78726D]" />
                      {formatDate(detail.order.created_at)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#78726D]">วันส่งรูป</p>
                    <p className="mt-0.5 font-semibold text-[#302D2B]">
                      {detail.order.submitted_at
                        ? formatDateTime(detail.order.submitted_at)
                        : 'ยังไม่ยืนยันส่งรูป'}
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <p className="text-[11px] text-[#78726D]">ความคืบหน้ารูปภาพ</p>
                    <p className="mt-0.5 font-bold text-[#146145] tabular-nums">
                      {isUnlimitedPairProduct(detail.product)
                        ? `${detail.uploads.length} รูป (${calculateFrame4x6Summary(detail.uploads.length, detail.product).billablePairs} คู่ · ฿${calculateFrame4x6Summary(detail.uploads.length, detail.product).promoPrice.toLocaleString('th-TH')})`
                        : `${detail.uploads.length}/${detail.slots.length} ช่อง`}
                    </p>
                  </div>
                </div>

                {/* Status Selector (WarmSelect - zero native dark select!) */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#78726D]">
                    เปลี่ยนสถานะออเดอร์
                  </label>
                  <WarmSelect
                    disabled={updatingStatus || quickStatusBusy}
                    value={detail.order.status}
                    title={`เปลี่ยนสถานะ ${orderCode}`}
                    compact
                    onChange={(val) => void handleSafeStatusUpdate(val as OrderStatus)}
                    options={ALL_STATUSES.map((st) => ({
                      value: st,
                      label: ORDER_STATUS_META[st].label,
                    }))}
                  />
                </div>

                {/* Order Economics (Revenue Summary + Inline Edit) */}
                {resolvedEcon && (
                  <div className="rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold text-[#78726D]">
                          ยอดขายออเดอร์ (สถิติ)
                        </span>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="text-base font-bold text-[#302D2B] tabular-nums">
                            ฿{resolvedEcon.grandTotal.toLocaleString('th-TH')}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              resolvedEcon.source === 'recorded'
                                ? 'bg-[#E5F6ED] text-[#146145]'
                                : 'bg-[#FDF3DD] text-[#835611]'
                            }`}
                          >
                            {resolvedEcon.source === 'recorded' ? 'บันทึกจริง' : 'ประมาณการ'}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              resolvedEcon.paymentMethod === 'COD'
                                ? 'bg-[#FEF3C7] text-[#92400E]'
                                : 'bg-[#EFF6FF] text-[#1D4ED8]'
                            }`}
                          >
                            {resolvedEcon.paymentMethod === 'COD'
                              ? resolvedEcon.codFee > 0
                                ? `ปลายทาง (ค่า COD ฿${resolvedEcon.codFee})`
                                : 'ปลายทาง (COD)'
                              : 'โอนเงิน'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => (editingEcon ? setEditingEcon(false) : openEconEditor())}
                        className="min-h-[34px] rounded-full border border-[#EAE8E5] bg-white px-3 text-[11px] font-semibold text-[#302D2B] hover:border-[#C65137] hover:text-[#C65137]"
                      >
                        {editingEcon ? 'ยกเลิก' : 'แก้ยอดจริง'}
                      </button>
                    </div>

                    {editingEcon && (
                      <div className="mt-3 space-y-2.5 border-t border-[#EAE8E5] pt-3">
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="mb-1 block text-[10.5px] font-semibold text-[#78726D]">
                              ราคาสินค้า
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={econSubtotal === 0 ? '' : String(econSubtotal)}
                              onChange={(e) =>
                                setEconSubtotal(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                              }
                              className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10.5px] font-semibold text-[#78726D]">
                              ค่าส่ง
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={econShipping === 0 ? '' : String(econShipping)}
                              onChange={(e) =>
                                setEconShipping(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                              }
                              className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-[10.5px] font-semibold text-[#78726D]">
                              ส่วนลด
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={econDiscount === 0 ? '' : String(econDiscount)}
                              onChange={(e) =>
                                setEconDiscount(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                              }
                              className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                            />
                          </div>
                        </div>
                        {econPaymentMethod === 'COD' && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="text-[11px] font-bold text-amber-950">
                                ค่าธรรมเนียมเก็บปลายทาง (COD)
                              </label>
                              <div className="relative w-24">
                                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-amber-700">
                                  +฿
                                </span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={econCodFee === 0 ? '' : String(econCodFee)}
                                  onChange={(e) =>
                                    setEconCodFee(
                                      parseInt(e.target.value.replace(/\D/g, ''), 10) || 0,
                                    )
                                  }
                                  placeholder="0"
                                  className="input-minimal bg-white py-1 pl-7 pr-2 text-right text-xs font-bold text-amber-950 tabular-nums"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {[0, 20, 30, 40, 50].map((fee) => (
                                <button
                                  key={fee}
                                  type="button"
                                  onClick={() => setEconCodFee(fee)}
                                  className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition ${
                                    econCodFee === fee
                                      ? 'border-amber-600 bg-amber-600 text-white'
                                      : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                                  }`}
                                >
                                  {fee === 0 ? 'ฟรี' : `+${fee}.-`}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <div className="inline-flex rounded-full border border-[#EAE8E5] bg-white p-0.5">
                            {(['TRANSFER', 'COD'] as const).map((pm) => (
                              <button
                                key={pm}
                                type="button"
                                onClick={() => {
                                  setEconPaymentMethod(pm);
                                  if (pm === 'COD' && econCodFee === 0) {
                                    const defCod = loadBillSettings().defaultCodFee;
                                    if (defCod > 0) setEconCodFee(defCod);
                                  }
                                }}
                                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                                  econPaymentMethod === pm
                                    ? pm === 'COD'
                                      ? 'bg-[#F59E0B] text-white'
                                      : 'bg-[#302D2B] text-white'
                                    : 'text-[#78726D]'
                                }`}
                              >
                                {pm === 'COD' ? 'ปลายทาง (COD)' : 'โอนเงิน'}
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            disabled={savingEcon}
                            onClick={() => void handleSaveEconomics()}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-bold text-white hover:bg-[#AE422A] disabled:opacity-50"
                          >
                            {savingEcon ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            บันทึกยอด ฿
                            {Math.max(
                              0,
                              econSubtotal +
                                econShipping +
                                (econPaymentMethod === 'COD' ? econCodFee : 0) -
                                econDiscount,
                            ).toLocaleString('th-TH')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Collapsible "ข้อมูลจัดส่ง" (พับไว้เป็นค่าเริ่มต้นตามสเปก) */}
              <div
                ref={shippingSectionRef}
                className="overflow-hidden rounded-2xl border border-[#EAE8E5] bg-white"
              >
                <button
                  type="button"
                  onClick={() => setShippingExpanded((v) => !v)}
                  aria-expanded={shippingExpanded}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#FAF9F7]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F3F0] text-[#5A544F]">
                      <MapPin className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#302D2B]">ข้อมูลจัดส่ง</p>
                      <p className="truncate text-xs text-[#78726D]">
                        {savedTrackingNumber
                          ? `เลขพัสดุ: ${savedTrackingNumber}`
                          : hasShippingInfo
                            ? `${detail.order.field_values?.shipping_name || 'มีชื่อผู้รับ'} · แตะเพื่อดูที่อยู่`
                            : 'ยังไม่กรอกที่อยู่ · แตะเพื่อดูหรือกรอกเลขพัสดุ'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {hasShippingInfo && (
                      <span className="rounded-full bg-[#E5F6ED] px-2 py-0.5 text-[11px] font-semibold text-[#146145]">
                        มีที่อยู่
                      </span>
                    )}
                    {shippingExpanded ? (
                      <ChevronUp className="h-4 w-4 text-[#78726D]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#78726D]" />
                    )}
                  </div>
                </button>

                {shippingExpanded && (
                  <div className="border-t border-[#EAE8E5] px-4 py-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#78726D]">
                        ชื่อผู้รับ · เบอร์โทร · ที่อยู่จัดส่ง
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            editingShipping ? setEditingShipping(false) : openShippingEditor()
                          }
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#C65137]/40 bg-[#FDF6F4] px-3 text-xs font-semibold text-[#C65137] transition hover:bg-[#C65137] hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {editingShipping
                            ? 'ยกเลิก'
                            : hasShippingInfo
                              ? 'แก้ไขที่อยู่'
                              : 'กรอกที่อยู่ให้ลูกค้า'}
                        </button>
                        {hasShippingInfo && !editingShipping && (
                          <button
                            type="button"
                            onClick={() => void handleCopyShipping()}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-3 text-xs font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4]"
                          >
                            {copiedShipping ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#146145]" />
                                คัดลอกแล้ว
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                คัดลอก
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {editingShipping ? (
                      <div className="space-y-3 rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] p-3.5">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                            ชื่อ-นามสกุลผู้รับ
                          </label>
                          <input
                            type="text"
                            value={shipNameDraft}
                            onChange={(e) => setShipNameDraft(e.target.value)}
                            placeholder="เช่น คุณสมหญิง ใจดี"
                            className="input-minimal bg-white py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                            เบอร์โทรศัพท์
                          </label>
                          <input
                            type="tel"
                            value={shipPhoneDraft}
                            onChange={(e) => setShipPhoneDraft(e.target.value)}
                            placeholder="เช่น 081-234-5678"
                            className="input-minimal bg-white py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                            ที่อยู่จัดส่ง (ก๊อปวางจากแชทได้เลย)
                          </label>
                          <textarea
                            rows={3}
                            value={shipAddressDraft}
                            onChange={(e) => setShipAddressDraft(e.target.value)}
                            placeholder="บ้านเลขที่ / ถนน / ตำบล / อำเภอ / จังหวัด / รหัสไปรษณีย์"
                            className="input-minimal bg-white py-2 text-sm resize-y"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={savingShipping}
                            onClick={() => setEditingShipping(false)}
                            className="min-h-[38px] rounded-full border border-[#EAE8E5] bg-white px-4 text-xs font-semibold text-[#302D2B]"
                          >
                            ยกเลิก
                          </button>
                          <button
                            type="button"
                            disabled={savingShipping}
                            onClick={() => void handleSaveCustomerShipping()}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-bold text-white hover:bg-[#AE422A] disabled:opacity-50"
                          >
                            {savingShipping ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            บันทึกที่อยู่จัดส่ง
                          </button>
                        </div>
                      </div>
                    ) : hasShippingInfo ? (
                      <dl className="divide-y divide-[#EAE8E5] text-xs sm:text-sm">
                        <div className="flex justify-between gap-4 py-2">
                          <dt className="text-[#78726D]">ชื่อผู้รับ</dt>
                          <dd className="text-right font-semibold text-[#302D2B]">
                            {detail.order.field_values?.shipping_name || '-'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4 py-2">
                          <dt className="text-[#78726D]">เบอร์โทรศัพท์</dt>
                          <dd className="text-right font-semibold text-[#302D2B]">
                            {detail.order.field_values?.shipping_phone || '-'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-4 py-2">
                          <dt className="text-[#78726D]">ที่อยู่จัดส่ง</dt>
                          <dd className="max-w-[68%] whitespace-pre-wrap text-right font-medium text-[#302D2B]">
                            {detail.order.field_values?.shipping_address || '-'}
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="rounded-xl bg-[#FAF9F7] px-3 py-2.5 text-xs text-[#78726D]">
                        ลูกค้ายังไม่ได้กรอกชื่อ-ที่อยู่จัดส่ง (กด “กรอกที่อยู่ให้ลูกค้า” ด้านบนเพื่อกรอกแทนได้ทันที)
                      </p>
                    )}

                    {/* Tracking Number Form */}
                    <div className="border-t border-[#EAE8E5] pt-3.5 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#302D2B]">
                        <Truck className="h-4 w-4 text-[#C65137]" />
                        <span>บันทึกเลขพัสดุ (Tracking Number)</span>
                      </div>

                      {trackingError && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                          {trackingError}
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <WarmSelect
                          value={carrier}
                          onChange={(val) => setCarrier(val)}
                          title="เลือกบริษัทขนส่ง"
                          compact
                          options={COURIER_OPTIONS.map((c) => ({
                            value: c.value,
                            label: c.label,
                          }))}
                        />
                        <input
                          ref={trackingInputRef}
                          type="text"
                          value={trackingNumber}
                          onChange={(e) => setTrackingNumber(e.target.value)}
                          placeholder="เช่น TH0123456789"
                          className="input-minimal bg-white py-2.5 font-mono text-sm"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={!trackingNumber.trim() || savingTracking}
                          onClick={() => void handleSaveTracking()}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#AE422A] disabled:opacity-45"
                        >
                          {savingTracking ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              กำลังบันทึก...
                            </>
                          ) : (
                            <>
                              <Truck className="h-3.5 w-3.5" />
                              บันทึกเลขพัสดุ & จัดส่งแล้ว
                            </>
                          )}
                        </button>

                        {trackingNumber.trim() && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopyShippedMessage()}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-3.5 text-xs font-semibold text-[#302D2B] hover:bg-[#F7F6F4]"
                            >
                              {copiedTrackingMsg ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#146145]" />
                                  คัดลอกข้อความแล้ว
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  คัดลอกแจ้งลูกค้า
                                </>
                              )}
                            </button>
                            <a
                              href={getTrackingUrl(carrier, trackingNumber)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-[#C65137] hover:underline"
                            >
                              เช็กเว็บขนส่ง
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Photo Preview + Admin Upload on Behalf of Customer */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
                <input
                  ref={adminMultiPhotoRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
                  className="hidden"
                  onChange={(e) => void handleAdminMultiFiles(e.target.files)}
                />
                <input
                  ref={adminSlotPhotoRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
                  className="hidden"
                  onChange={(e) => void handleAdminSingleSlotFile(e.target.files?.[0])}
                />

                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78726D]">
                      {isUnlimitedPairProduct(detail.product)
                        ? `พรีวิวรูปกรอบขาว 4×6 นิ้ว (${detail.uploads.length} รูป)`
                        : `พรีวิวผังรูปและข้อความ (${detail.uploads.length}/${detail.slots.length})`}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#78726D]">
                      แตะที่ช่องรูปหรือกดปุ่มด้านขวาเพื่ออัปโหลด/เปลี่ยนรูปแทนลูกค้าได้ทันที
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(adminUploadProgress)}
                      onClick={() => adminMultiPhotoRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#1E7E52] px-3.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#176441] active:scale-[0.97] disabled:opacity-50"
                    >
                      {adminUploadProgress ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          กำลังอัปโหลด...
                        </>
                      ) : (
                        <>
                          <ImagePlus className="h-3.5 w-3.5" />
                          อัปโหลดรูปแทนลูกค้า
                        </>
                      )}
                    </button>
                    {uploadLinkPath && (
                      <a
                        href={uploadLinkPath}
                        target="_blank"
                        rel="noreferrer"
                        title="เปิดหน้าอัปโหลดมุมมองลูกค้า"
                        className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-[#EAE8E5] bg-white text-[#5A544F] transition hover:border-[#C65137]/50 hover:text-[#C65137]"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>
                </div>

                {adminUploadProgress && (
                  <div className="mb-3 flex items-center gap-2 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED] px-3 py-2 text-xs font-semibold text-[#146145]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{adminUploadProgress}</span>
                  </div>
                )}

                {adminUploadError && (
                  <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                    {adminUploadError}
                  </div>
                )}
                {isUnlimitedPairProduct(detail.product) ? (
                  <div className="space-y-3">
                    {detail.uploads.length > 0 && (() => {
                      const s = calculateFrame4x6Summary(detail.uploads.length, detail.product);
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED]/70 px-3.5 py-2.5 text-xs text-[#146145]">
                          <span className="font-semibold">
                            จำนวน {detail.uploads.length} รูป ({s.billablePairs} คู่ / {s.billableFrames} กรอบ)
                          </span>
                          <span className="font-bold tabular-nums">
                            ฿{s.promoPrice.toLocaleString('th-TH')}
                            {s.savings > 0 ? ` (ประหยัด ฿${s.savings.toLocaleString('th-TH')})` : ''}
                          </span>
                        </div>
                      );
                    })()}
                    {detail.uploads.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#EAE8E5] bg-[#FAF9F7] p-6 text-center text-xs text-[#78726D]">
                        ลูกค้ายังไม่ได้อัปโหลดรูปภาพ
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {detail.slots
                          .filter((slot) => uploadsBySlotId.has(slot.id))
                          .map((slot) => {
                            const u = uploadsBySlotId.get(slot.id)!;
                            const transform = resolveFrameTransform(
                              slot.slot_key,
                              detail.order.field_values ?? {},
                              u,
                            );
                            const isLandscape = transform.orientation === 'landscape';
                            const edited = isCropModified(transform);
                            return (
                              <div
                                key={slot.id}
                                className="flex flex-col justify-between rounded-xl border border-[#EAE8E5] bg-white p-2"
                              >
                                <div className="flex flex-1 items-center justify-center py-1">
                                  <div
                                    className={`relative w-full overflow-hidden rounded-lg bg-[#FAF9F7] ${
                                      isLandscape ? 'aspect-[3/2]' : 'aspect-[2/3]'
                                    }`}
                                  >
                                    {u.thumb_url && (
                                      <img
                                        src={u.thumb_url}
                                        alt={slot.label_display}
                                        style={getFrameImageStyle(transform)}
                                        className="h-full w-full"
                                      />
                                    )}
                                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#302D2B]">
                                      #{slot.sort_order + 1}
                                    </span>
                                    <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                                      {isLandscape ? 'แนวนอน 6×4' : 'แนวตั้ง 4×6'}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px]">
                                  <span className="truncate font-medium text-[#302D2B]">
                                    {slot.label_display}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-1">
                                    {edited && (
                                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                                        {Math.round(transform.zoom * 100)}%
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleAdminSelectSlotForUpload(slot)}
                                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                                    >
                                      เปลี่ยน
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingSlotId === slot.id}
                                      onClick={() => void handleAdminDeleteSingleSlot(slot)}
                                      className="rounded px-1 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                                    >
                                      ลบ
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                ) : (
                  <SlotGrid
                    product={detail.product}
                    slots={detail.slots}
                    uploadsBySlotId={uploadsBySlotId}
                    duplicateHashes={duplicateHashes}
                    fieldValues={detail.order.field_values ?? {}}
                    selectedVariant={detail.order.selected_variant ?? {}}
                    readOnly={false}
                    swapSourceSlotId={null}
                    onSelectSlot={(slot) => handleAdminSelectSlotForUpload(slot)}
                  />
                )}

                {(detail.order.status === 'PENDING_UPLOAD' ||
                  detail.order.status === 'PENDING_PAYMENT') &&
                  totalExportUploads > 0 && (
                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED]/75 px-3.5 py-2.5">
                      <span className="text-xs font-semibold text-[#146145]">
                        ลงรูปครบแล้ว ({totalExportUploads} รูป) — พร้อมส่งเข้าคิวออกแบบ
                      </span>
                      <button
                        type="button"
                        disabled={updatingStatus || quickStatusBusy}
                        onClick={handleAdminSubmitOnBehalf}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#1E7E52] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-[#176441] active:scale-95 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        ยืนยันส่งออเดอร์แทนลูกค้า
                      </button>
                    </div>
                  )}
              </div>

              {/* 5. Variants & Custom Fields (Editable by Admin on behalf of customer) */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78726D]">
                    ตัวเลือกกรอบและข้อความลูกค้า
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        editingCustomerData
                          ? setEditingCustomerData(false)
                          : openCustomerDataEditor()
                      }
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#C65137]/40 bg-[#FDF6F4] px-3 text-xs font-semibold text-[#C65137] transition hover:bg-[#C65137] hover:text-white"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {editingCustomerData ? 'ยกเลิก' : 'กรอก/แก้ไขให้ลูกค้า'}
                    </button>
                    {!editingCustomerData && (
                      <button
                        type="button"
                        onClick={handleCopyTextForDesigner}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-3 text-xs font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4]"
                      >
                        {copiedSummary ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#146145]" />
                            คัดลอกแล้ว
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            คัดลอกออกแบบ
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {editingCustomerData ? (
                  <div className="space-y-3.5 rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] p-3.5">
                    {/* Product Variants */}
                    {(detail.product.variants ?? []).map((v) => (
                      <div key={v.key}>
                        <label className="mb-1.5 block text-xs font-semibold text-[#302D2B]">
                          {v.label}
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {(v.options ?? []).map((opt) => {
                            const active = variantDraft[v.key] === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setVariantDraft((prev) => ({ ...prev, [v.key]: opt.value }))
                                }
                                className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold transition ${
                                  active
                                    ? 'border-[#C65137] bg-[#C65137] text-white'
                                    : 'border-[#EAE8E5] bg-white text-[#302D2B]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    {/* Product Custom Fields */}
                    {detail.fields.map((f) => (
                      <div key={f.id}>
                        <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                          {f.label_th}
                        </label>
                        {f.input_type === 'select' && f.options && f.options.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {f.options.map((opt) => {
                              const active = (fieldsDraft[f.field_key] ?? '') === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    setFieldsDraft((prev) => ({ ...prev, [f.field_key]: opt.value }))
                                  }
                                  className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold ${
                                    active
                                      ? 'border-[#302D2B] bg-[#302D2B] text-white'
                                      : 'border-[#EAE8E5] bg-white text-[#302D2B]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={fieldsDraft[f.field_key] ?? ''}
                            onChange={(e) =>
                              setFieldsDraft((prev) => ({
                                ...prev,
                                [f.field_key]: e.target.value,
                              }))
                            }
                            placeholder={f.default_value ?? ''}
                            className="input-minimal bg-white py-2 text-sm"
                          />
                        )}
                      </div>
                    ))}

                    {/* Optional Single-Frame Caption & Orientation */}
                    {detail.slots.length <= 1 && !isUnlimitedPairProduct(detail.product) && (
                      <>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                            ข้อความบนรูป / กรอบ (ไม่บังคับ)
                          </label>
                          <input
                            type="text"
                            value={fieldsDraft.frame_caption ?? ''}
                            onChange={(e) =>
                              setFieldsDraft((prev) => ({
                                ...prev,
                                frame_caption: e.target.value,
                              }))
                            }
                            placeholder="เช่น Happy Birthday, ชื่อคู่รัก, วันที่พิเศษ"
                            className="input-minimal bg-white py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                            แนวกรอบ
                          </label>
                          <div className="inline-flex rounded-full border border-[#EAE8E5] bg-white p-0.5">
                            {[
                              { val: 'portrait', label: 'แนวตั้ง (4×6)' },
                              { val: 'landscape', label: 'แนวนอน (6×4)' },
                            ].map((o) => (
                              <button
                                key={o.val}
                                type="button"
                                onClick={() =>
                                  setFieldsDraft((prev) => ({ ...prev, frame_orientation: o.val }))
                                }
                                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                                  fieldsDraft.frame_orientation === o.val
                                    ? 'bg-[#302D2B] text-white'
                                    : 'text-[#5A544F]'
                                }`}
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Customer Note */}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                        หมายเหตุเพิ่มเติม
                      </label>
                      <textarea
                        rows={2}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="รายละเอียดเพิ่มเติมจากลูกค้าในแชท"
                        className="input-minimal bg-white py-2 text-sm resize-y"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingCustomerData}
                        onClick={() => setEditingCustomerData(false)}
                        className="min-h-[38px] rounded-full border border-[#EAE8E5] bg-white px-4 text-xs font-semibold text-[#302D2B]"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        disabled={savingCustomerData}
                        onClick={() => void handleSaveCustomerData()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-bold text-white hover:bg-[#AE422A] disabled:opacity-50"
                      >
                        {savingCustomerData ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        บันทึกข้อมูลให้ลูกค้า
                      </button>
                    </div>
                  </div>
                ) : (
                <dl className="divide-y divide-[#EAE8E5] text-xs sm:text-sm">
                  {(detail.product.variants ?? []).map((v) => {
                    const val = detail.order.selected_variant?.[v.key];
                    const opt = v.options?.find((o) => o.value === val);
                    return (
                      <div key={v.key} className="flex justify-between gap-4 py-2">
                        <dt className="text-[#78726D]">{v.label}</dt>
                        <dd className="text-right font-medium text-[#302D2B]">
                          {opt?.label ?? val ?? '-'}
                        </dd>
                      </div>
                    );
                  })}
                  {detail.fields.map((f) => {
                    const rawVal = detail.order.field_values?.[f.field_key] ?? '';
                    const opt = f.options?.find((o) => o.value === rawVal);
                    return (
                      <div key={f.id} className="flex justify-between gap-4 py-2">
                        <dt className="text-[#78726D]">{f.label_th}</dt>
                        <dd className="max-w-[60%] whitespace-pre-wrap text-right font-medium text-[#302D2B]">
                          {opt?.label ?? (rawVal || '-')}
                        </dd>
                      </div>
                    );
                  })}
                  {detail.order.field_values?.frame_orientation && (
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-[#78726D]">แนวกรอบ</dt>
                      <dd className="text-right font-semibold text-[#302D2B]">
                        {detail.order.field_values.frame_orientation === 'landscape'
                          ? 'แนวนอน (6×4)'
                          : 'แนวตั้ง (4×6)'}
                      </dd>
                    </div>
                  )}
                  {detail.order.field_values?.frame_caption?.trim() && (
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-[#78726D]">ข้อความบนรูป / กรอบ</dt>
                      <dd className="max-w-[65%] whitespace-pre-wrap text-right font-semibold text-[#302D2B]">
                        {detail.order.field_values.frame_caption.trim()}
                      </dd>
                    </div>
                  )}
                  {detail.order.customer_note && (
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-[#78726D]">หมายเหตุ</dt>
                      <dd className="max-w-[65%] whitespace-pre-wrap text-right font-medium text-[#302D2B]">
                        {detail.order.customer_note}
                      </dd>
                    </div>
                  )}
                </dl>
                )}

                {(() => {
                  const modified = getModifiedSlotLabels(detail.slots, detail.order.field_values);
                  if (modified.length === 0) return null;
                  return (
                    <div className="mt-3 rounded-xl border border-[#C65137]/25 bg-[#FDF6F4] p-3">
                      <p className="mb-1.5 text-xs font-semibold text-[#8A3623]">
                        ✏️ ป้ายชื่อเดือน/ช่องที่ลูกค้าแก้ไข ({modified.length} ช่อง)
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 text-xs">
                        {modified.map(({ slot, defaultLabel, customLabel }) => (
                          <div
                            key={slot.id}
                            className="rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-[#EAE8E5]"
                          >
                            <span className="text-[10px] text-[#78726D] line-through">
                              {defaultLabel}
                            </span>
                            <p className="font-semibold text-[#302D2B]">{customLabel}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* 6. Draft Proofs (order_proofs) */}
              <div
                ref={proofSectionRef}
                className="rounded-2xl border border-[#EAE8E5] bg-white p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78726D]">
                      ดราฟต์ตรวจแบบ
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[#78726D]">
                      อัปโหลดดราฟต์ให้ลูกค้าตรวจและยืนยันในลิงก์เดิม สถานะจะเปลี่ยนเป็น “รอตรวจแบบ” อัตโนมัติ
                    </p>
                  </div>
                  <input
                    ref={proofInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void handleUploadProof(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    disabled={uploadingProof}
                    onClick={() => proofInputRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#AE422A] disabled:opacity-50"
                  >
                    {uploadingProof ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        กำลังอัปโหลด...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        ส่งดราฟต์เวอร์ชันใหม่
                      </>
                    )}
                  </button>
                </div>

                <label className="mb-3 inline-flex cursor-pointer items-center gap-2 text-xs text-[#302D2B]">
                  <input
                    type="checkbox"
                    checked={applyWatermark}
                    onChange={(e) => setApplyWatermark(e.target.checked)}
                    className="h-4 w-4 rounded border-[#EAE8E5] accent-[#C65137]"
                  />
                  ติดลายน้ำ “YIMORY • PREVIEW ONLY” อัตโนมัติก่อนอัปโหลด
                </label>

                {proofError && (
                  <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {proofError}
                  </div>
                )}

                {(detail.proofs ?? []).length === 0 ? (
                  <p className="rounded-xl bg-[#FAF9F7] px-3.5 py-3 text-center text-xs text-[#78726D]">
                    ยังไม่มีดราฟต์ตรวจแบบสำหรับออเดอร์นี้
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {(detail.proofs ?? []).map((proof) => (
                      <div
                        key={proof.id}
                        className="flex items-start gap-3 rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] p-3 text-xs"
                      >
                        {proof.proof_url && (
                          <a
                            href={proof.proof_url}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 overflow-hidden rounded-lg border border-[#EAE8E5] bg-white"
                          >
                            <img
                              src={proof.proof_url}
                              alt={`v${proof.version}`}
                              className="h-16 w-16 object-cover"
                            />
                          </a>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#302D2B]">
                              เวอร์ชัน v{proof.version}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                proof.status === 'APPROVED'
                                  ? 'bg-[#E5F6ED] text-[#146145]'
                                  : proof.status === 'REVISION'
                                    ? 'bg-[#FDF3DD] text-[#835611]'
                                    : 'bg-[#F1EDFC] text-[#624696]'
                              }`}
                            >
                              {proof.status === 'APPROVED'
                                ? 'ลูกค้ายืนยันแบบแล้ว'
                                : proof.status === 'REVISION'
                                  ? 'ลูกค้าขอแก้ไข'
                                  : 'รอตรวจแบบ'}
                            </span>
                          </div>
                          {proof.customer_feedback && (
                            <p className="mt-1 whitespace-pre-wrap rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-[#302D2B]">
                              “{proof.customer_feedback}”
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 7. Files Manifest */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#78726D]">
                  รายการไฟล์ที่จะรวมใน ZIP ({detail.uploads.length}/{detail.slots.length})
                </h3>
                <div className="divide-y divide-[#EAE8E5] text-xs">
                  {detail.slots.map((slot) => {
                    const u = uploadsBySlotId.get(slot.id);
                    const isLowRes = Boolean(
                      u &&
                        ((u.width && u.width < LOW_RES_THRESHOLD_PX) ||
                          (u.height && u.height < LOW_RES_THRESHOLD_PX)),
                    );
                    const isDup = Boolean(u && duplicateHashes.has(u.file_hash));

                    return (
                      <div key={slot.id} className="flex items-center justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <div className="font-medium text-[#302D2B]">
                            {String(slot.sort_order).padStart(2, '0')} · {slot.label_display}
                          </div>
                          <div className="truncate font-mono text-[11px] text-[#78726D]">
                            {u ? u.renamed_filename : 'ยังไม่ได้อัปโหลด'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-right">
                          {u ? (
                            <>
                              {(isLowRes || isDup) && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF3DD] px-2 py-0.5 text-[10px] font-semibold text-[#835611]">
                                  <AlertTriangle className="h-3 w-3" />
                                  {isLowRes && isDup
                                    ? 'เล็ก+ซ้ำ'
                                    : isLowRes
                                      ? 'ต่ำกว่า 800px'
                                      : 'รูปซ้ำ'}
                                </span>
                              )}
                              <span className="text-[11px] text-[#78726D] tabular-nums">
                                {u.width && u.height ? `${u.width}×${u.height}` : '-'} ·{' '}
                                {(u.file_size_bytes / (1024 * 1024)).toFixed(2)} MB
                              </span>
                            </>
                          ) : (
                            <span className="rounded-full bg-[#F0F1F2] px-2 py-0.5 text-[10px] text-[#515962]">
                              ว่าง
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 8. Danger Zone: R2 cleanup / full delete */}
              <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-rose-800">
                  จัดการพื้นที่จัดเก็บ (R2) และลบออเดอร์
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-rose-900/80">
                  หลังส่งมอบงานและ Export ZIP แล้ว สามารถล้างไฟล์รูปเพื่อคืนพื้นที่ได้ทันที (ระบบลบอัตโนมัติหลัง 60 วัน)
                </p>

                {deleteError && (
                  <div className="mt-2.5 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs text-rose-700">
                    {deleteError}
                  </div>
                )}

                {!deleteModeConfirm ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        deleting ||
                        (totalExportUploads === 0 && (detail.proofs ?? []).length === 0)
                      }
                      onClick={() => setDeleteModeConfirm('files_only')}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ล้างเฉพาะไฟล์รูป R2
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setDeleteModeConfirm('full')}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-rose-600 px-3.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ลบออเดอร์นี้ทั้งหมด
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl border border-rose-300 bg-white p-3 text-xs">
                    <p className="font-semibold text-rose-900">
                      {deleteModeConfirm === 'files_only'
                        ? isBundle
                          ? `ยืนยันล้างไฟล์รูปและดราฟต์ทั้ง ${bundleSiblings.length} ชิ้นของ ${orderCode} ออกจาก R2?`
                          : `ยืนยันล้างไฟล์รูปและดราฟต์ทั้งหมดของ ${orderCode} ออกจาก R2?`
                        : isBundle
                          ? `ยืนยันลบออเดอร์รวม ${bundleSiblings.length} ชิ้น (${orderCode}) พร้อมไฟล์รูปทั้งหมดถาวร?`
                          : `ยืนยันลบออเดอร์ ${orderCode} พร้อมไฟล์รูปทั้งหมดถาวร?`}
                    </p>
                    <p className="mt-1 text-[11px] text-[#78726D]">
                      การลบนี้ไม่สามารถกู้คืนได้ กรุณาตรวจสอบว่าได้ Export ZIP เก็บไว้แล้ว
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setDeleteModeConfirm(null)}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#EAE8E5] bg-white px-4 text-xs font-semibold text-[#302D2B]"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete()}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {deleting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            กำลังลบ...
                          </>
                        ) : (
                          'ยืนยันลบถาวร'
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
