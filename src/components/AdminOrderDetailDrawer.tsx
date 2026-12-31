import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  confirmAdminProofUpload,
  deleteAdminOrder,
  fetchAdminOrderDetail,
  patchAdminOrder,
  requestAdminProofUploadUrl,
} from '../lib/api';
import {
  createWatermarkedProofBlob,
  LOW_RES_THRESHOLD_PX,
  uploadBlobToPresignedUrl,
} from '../lib/imageUtils';
import {
  buildShippedNotifyMessage,
  COURIER_OPTIONS,
  getTrackingUrl,
} from '../lib/tracking';
import {
  getFrameImageStyle,
  isCropModified,
  resolveFrameTransform,
} from '../lib/frameCrop';
import { calculateFrame4x6Summary, isUnlimitedPairProduct } from '../lib/pairPricing';
import { getEditableLabelSlots, getModifiedSlotLabels, getResolvedSlotLabel } from '../lib/slotLabels';
import {
  ORDER_STATUS_META,
  type CustomerOrderPayload,
  type OrderStatus,
} from '../types/domain';
import { SlotGrid } from './SlotGrid';
import { StatusBadge } from './StatusBadge';

const ALL_STATUSES: OrderStatus[] = [
  'PENDING_UPLOAD',
  'SUBMITTED',
  'DRAFTING',
  'WAITING_APPROVAL',
  'APPROVED',
  'PRINTING',
  'SHIPPED',
  'CANCELLED',
];

interface AdminOrderDetailDrawerProps {
  jwt: string;
  orderCode: string;
  exporting: boolean;
  exportProgress: string;
  updatingStatus: boolean;
  onClose: () => void;
  onStatusChange: (orderCode: string, nextStatus: OrderStatus) => Promise<void>;
  onExportZip: (orderCode: string) => Promise<void>;
  onDeleted: (orderCode: string, mode: 'files_only' | 'full') => void;
}

export function AdminOrderDetailDrawer({
  jwt,
  orderCode,
  exporting,
  exportProgress,
  updatingStatus,
  onClose,
  onStatusChange,
  onExportZip,
  onDeleted,
}: AdminOrderDetailDrawerProps) {
  const [detail, setDetail] = useState<CustomerOrderPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [copiedShipping, setCopiedShipping] = useState(false);

  // Tracking number state
  const [carrier, setCarrier] = useState('flash');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [savingTracking, setSavingTracking] = useState(false);
  const [trackingSaved, setTrackingSaved] = useState(false);
  const [copiedTrackingMsg, setCopiedTrackingMsg] = useState(false);

  // Phase 2: Proof upload state
  const proofInputRef = useRef<HTMLInputElement | null>(null);
  const [applyWatermark, setApplyWatermark] = useState(true);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);

  // Admin delete state (R2 cleanup / full order delete)
  const [deleteModeConfirm, setDeleteModeConfirm] = useState<'files_only' | 'full' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchAdminOrderDetail(jwt, orderCode)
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
  }, [jwt, orderCode]);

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

  const handleCopyTextForDesigner = async () => {
    if (!detail) return;
    const { order, product, fields } = detail;
    const lines: string[] = [
      `Order: ${order.order_code} (${product.name})`,
    ];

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
    if (!cleanTracking) return;
    setSavingTracking(true);
    setTrackingSaved(false);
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
      setTrackingSaved(true);
      setTimeout(() => setTrackingSaved(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกเลขพัสดุได้');
    } finally {
      setSavingTracking(false);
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
    if (!file) return;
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
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'อัปโหลดดราฟต์ไม่สำเร็จ');
    } finally {
      setUploadingProof(false);
      if (proofInputRef.current) proofInputRef.current.value = '';
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteModeConfirm) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAdminOrder(jwt, orderCode, deleteModeConfirm);
      if (deleteModeConfirm === 'files_only') {
        setDetail((prev) => (prev ? { ...prev, uploads: [], proofs: [] } : prev));
        setDeleteModeConfirm(null);
        onDeleted(orderCode, 'files_only');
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

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-yimory-ink/40 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col bg-yimory-bg shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-yimory-border bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-medium text-yimory-ink">{orderCode}</h2>
            {detail && <StatusBadge status={detail.order.status} />}
          </div>
          <div className="flex items-center gap-2">
            {detail && (
              <button
                type="button"
                disabled={detail.uploads.length === 0 || exporting}
                onClick={async () => {
                  await onExportZip(orderCode);
                  setDetail((prev) =>
                    prev && prev.order.status === 'SUBMITTED'
                      ? { ...prev, order: { ...prev.order, status: 'DRAFTING' } }
                      : prev,
                  );
                }}
                className="btn-primary px-4 py-1.5 text-xs"
              >
                {exporting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {exportProgress}
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Export ZIP
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-yimory-muted transition hover:bg-yimory-sand hover:text-yimory-ink"
              aria-label="ปิด"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-yimory-muted">
              <Loader2 className="h-5 w-5 animate-spin text-yimory-coral" />
              กำลังโหลดรายละเอียดออเดอร์และพรีวิวรูปภาพ...
            </div>
          ) : error || !detail ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              {error || 'ไม่พบข้อมูลออเดอร์'}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Order Meta + Status Control */}
              <div className="card-minimal grid gap-4 p-4 sm:grid-cols-2">
                <div className="space-y-1 text-xs">
                  <p className="text-yimory-muted">สินค้า</p>
                  <p className="font-medium text-yimory-ink">
                    {detail.product.name}{' '}
                    <span className="font-normal text-yimory-muted">({detail.product.slug})</span>
                  </p>
                  <p className="pt-1 text-yimory-muted">
                    ลูกค้า: <strong className="text-yimory-ink">{detail.order.customer_name || '-'}</strong>
                  </p>
                  <p className="text-yimory-muted">
                    ช่องทาง: <strong className="text-yimory-ink">{detail.order.channel}</strong>
                    {detail.order.external_ref ? ` • ${detail.order.external_ref}` : ''}
                  </p>
                </div>

                <div className="flex flex-col justify-between gap-2 text-xs">
                  <div>
                    <label className="mb-1 block text-yimory-muted">เปลี่ยนสถานะออเดอร์</label>
                    <select
                      disabled={updatingStatus}
                      value={detail.order.status}
                      onChange={async (e) => {
                        const next = e.target.value as OrderStatus;
                        await onStatusChange(orderCode, next);
                        setDetail((prev) =>
                          prev ? { ...prev, order: { ...prev.order, status: next } } : prev,
                        );
                      }}
                      className="input-minimal py-2 text-xs"
                    >
                      {ALL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {ORDER_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[11px] text-yimory-muted">
                    {isUnlimitedPairProduct(detail.product)
                      ? `อัปโหลดแล้ว ${detail.uploads.length} รูป (${calculateFrame4x6Summary(detail.uploads.length, detail.product).billablePairs} คู่ • ฿${calculateFrame4x6Summary(detail.uploads.length, detail.product).promoPrice.toLocaleString('th-TH')})`
                      : `อัปโหลดแล้ว ${detail.uploads.length}/${detail.slots.length} ช่อง`}
                    {detail.order.submitted_at
                      ? ` • ส่งงานเมื่อ ${new Date(detail.order.submitted_at).toLocaleString('th-TH')}`
                      : ''}
                  </p>
                </div>
              </div>

              {/* Shipping Info (ข้อมูลจัดส่งจากลูกค้า — วางด้านบนสุดให้แอดมินเห็นทันทีไม่ต้องเลื่อนหา) */}
              <div className="card-minimal p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-yimory-brown">
                    📦 ข้อมูลสำหรับจัดส่ง (ชื่อ • เบอร์โทร • ที่อยู่)
                  </h3>
                  {(detail.order.field_values?.shipping_name ||
                    detail.order.field_values?.shipping_phone ||
                    detail.order.field_values?.shipping_address) && (
                    <button
                      type="button"
                      onClick={() => void handleCopyShipping()}
                      className="btn-primary px-3.5 py-1.5 text-xs"
                    >
                      {copiedShipping ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          คัดลอกแล้ว
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          คัดลอกที่อยู่จัดส่ง
                        </>
                      )}
                    </button>
                  )}
                </div>

                {detail.order.field_values?.shipping_name ||
                detail.order.field_values?.shipping_phone ||
                detail.order.field_values?.shipping_address ? (
                  <dl className="divide-y divide-yimory-border/60 text-xs sm:text-sm">
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-yimory-muted">ชื่อ-นามสกุลผู้รับ</dt>
                      <dd className="text-right font-semibold text-yimory-ink">
                        {detail.order.field_values?.shipping_name || '-'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-yimory-muted">เบอร์โทรศัพท์</dt>
                      <dd className="text-right font-semibold text-yimory-ink">
                        {detail.order.field_values?.shipping_phone || '-'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-yimory-muted">ที่อยู่จัดส่ง</dt>
                      <dd className="max-w-[65%] whitespace-pre-wrap text-right font-medium text-yimory-ink">
                        {detail.order.field_values?.shipping_address || '-'}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="rounded-xl bg-yimory-bg/70 px-3 py-2.5 text-xs text-yimory-muted">
                    ลูกค้ายังไม่ได้กรอกชื่อ-ที่อยู่จัดส่งในหน้าเว็บ
                  </p>
                )}

                {/* กรอกเลข Tracking พัสดุ */}
                <div className="mt-4 border-t border-yimory-border/70 pt-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-yimory-brown">
                    <Truck className="h-4 w-4 text-yimory-coral" />
                    <span>บันทึกเลขพัสดุ (Tracking Number)</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={carrier}
                      onChange={(e) => setCarrier(e.target.value)}
                      className="input-minimal bg-white py-2 text-xs sm:text-sm"
                    >
                      {COURIER_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={trackingNumber}
                      onChange={(e) => setTrackingNumber(e.target.value)}
                      placeholder="กรอกเลขพัสดุ เช่น TH0123456789"
                      className="input-minimal bg-white py-2 font-mono text-xs sm:text-sm"
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!trackingNumber.trim() || savingTracking}
                      onClick={() => void handleSaveTracking()}
                      className="btn-primary px-4 py-2 text-xs"
                    >
                      {savingTracking ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          กำลังบันทึก...
                        </>
                      ) : trackingSaved ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          บันทึกแล้ว (จัดส่งแล้ว)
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
                          className="btn-secondary px-3.5 py-2 text-xs"
                        >
                          {copiedTrackingMsg ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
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
                          className="inline-flex items-center gap-1 text-xs font-medium text-yimory-coral hover:underline"
                        >
                          เช็กเว็บขนส่ง
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Template Visual Preview */}
              <div>
                <h3 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-yimory-muted">
                  {isUnlimitedPairProduct(detail.product)
                    ? `พรีวิวรูปกรอบขาว 4×6 นิ้ว (${detail.uploads.length} รูป)`
                    : 'พรีวิวผังรูปและข้อความบนกรอบ'}
                </h3>
                {isUnlimitedPairProduct(detail.product) ? (
                  <div className="space-y-3">
                    {detail.uploads.length > 0 && (() => {
                      const s = calculateFrame4x6Summary(detail.uploads.length, detail.product);
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950">
                          <span className="font-semibold">
                            จำนวน {detail.uploads.length} รูป ({s.billablePairs} คู่ / {s.billableFrames} กรอบ)
                          </span>
                          <span className="font-bold text-emerald-800 tabular-nums">
                            ยอดสินค้าโปร ฿{s.promoPrice.toLocaleString('th-TH')}
                            {s.savings > 0 ? ` (ประหยัด ฿${s.savings.toLocaleString('th-TH')})` : ''}
                          </span>
                        </div>
                      );
                    })()}
                    {detail.uploads.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-yimory-border bg-white p-6 text-center text-xs text-yimory-muted">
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
                                className="flex flex-col justify-between rounded-xl border border-yimory-border bg-white p-2 shadow-soft"
                              >
                                <div className="flex flex-1 items-center justify-center py-1">
                                  <div
                                    className={`relative w-full overflow-hidden rounded-lg bg-yimory-bg ${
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
                                    <span className="absolute left-1.5 top-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-yimory-ink">
                                      #{slot.sort_order + 1}
                                    </span>
                                    <span className="absolute bottom-1.5 left-1.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                                      {isLandscape ? 'แนวนอน 6×4' : 'แนวตั้ง 4×6'}
                                    </span>
                                  </div>
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-1 text-[11px]">
                                  <span className="truncate font-medium text-yimory-ink">
                                    {slot.label_display}
                                  </span>
                                  {edited && (
                                    <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-900">
                                      ซูม {Math.round(transform.zoom * 100)}%
                                    </span>
                                  )}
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
                    readOnly
                    swapSourceSlotId={null}
                    onSelectSlot={() => {}}
                  />
                )}
              </div>

              {/* Variants & Custom Fields */}
              <div className="card-minimal p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium uppercase tracking-wider text-yimory-muted">
                    ตัวเลือกกรอบและข้อความลูกค้า
                  </h3>
                  <button
                    type="button"
                    onClick={handleCopyTextForDesigner}
                    className="btn-secondary px-3 py-1 text-xs"
                  >
                    {copiedSummary ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        คัดลอกแล้ว
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        คัดลอกข้อความสำหรับออกแบบ
                      </>
                    )}
                  </button>
                </div>

                <dl className="divide-y divide-yimory-border/60 text-xs">
                  {(detail.product.variants ?? []).map((v) => {
                    const val = detail.order.selected_variant?.[v.key];
                    const opt = v.options?.find((o) => o.value === val);
                    return (
                      <div key={v.key} className="flex justify-between gap-4 py-2">
                        <dt className="text-yimory-muted">{v.label}</dt>
                        <dd className="text-right font-medium text-yimory-ink">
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
                        <dt className="text-yimory-muted">{f.label_th}</dt>
                        <dd className="max-w-[60%] whitespace-pre-wrap text-right font-medium text-yimory-ink">
                          {opt?.label ?? (rawVal || '-')}
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                {/* แสดงป้ายชื่อเดือน/ช่องที่ลูกค้าแก้ไขเอง (ถ้ามี) */}
                {(() => {
                  const modified = getModifiedSlotLabels(detail.slots, detail.order.field_values);
                  if (modified.length === 0) return null;
                  return (
                    <div className="mt-3 rounded-xl border border-yimory-coral/35 bg-yimory-coral-soft/45 p-3">
                      <p className="mb-1.5 text-xs font-semibold text-yimory-brown">
                        ✏️ ป้ายชื่อเดือน/ช่องที่ลูกค้าแก้ไข ({modified.length} ช่อง)
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 text-xs">
                        {modified.map(({ slot, defaultLabel, customLabel }) => (
                          <div
                            key={slot.id}
                            className="rounded-lg bg-white/90 px-2.5 py-1.5 ring-1 ring-yimory-border/70"
                          >
                            <span className="text-[10px] text-yimory-muted line-through">
                              {defaultLabel}
                            </span>
                            <p className="font-semibold text-yimory-ink">{customLabel}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Phase 2: Draft Proofs (order_proofs) */}
              <div className="card-minimal p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-medium uppercase tracking-wider text-yimory-muted">
                      ดราฟต์ตรวจแบบ (Phase 2 — order_proofs)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-yimory-muted">
                      อัปโหลดดราฟต์ให้ลูกค้าดูและกดยืนยันในลิงก์เดิม สถานะจะเปลี่ยนเป็น “รอลูกค้าตรวจแบบ” อัตโนมัติ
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
                    className="btn-primary px-3.5 py-1.5 text-xs"
                  >
                    {uploadingProof ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        กำลังอัปโหลดดราฟต์...
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5" />
                        ส่งดราฟต์เวอร์ชันใหม่
                      </>
                    )}
                  </button>
                </div>

                <label className="mb-3 inline-flex cursor-pointer items-center gap-2 text-xs text-yimory-ink">
                  <input
                    type="checkbox"
                    checked={applyWatermark}
                    onChange={(e) => setApplyWatermark(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-yimory-border accent-yimory-coral"
                  />
                  ติดลายน้ำ “YIMORY • PREVIEW ONLY” อัตโนมัติก่อนอัปโหลด
                </label>

                {proofError && (
                  <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {proofError}
                  </div>
                )}

                {(detail.proofs ?? []).length === 0 ? (
                  <p className="rounded-xl bg-yimory-bg/70 px-3.5 py-3 text-center text-xs text-yimory-muted">
                    ยังไม่มีดราฟต์ตรวจแบบสำหรับออเดอร์นี้
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {(detail.proofs ?? []).map((proof) => (
                      <div
                        key={proof.id}
                        className="flex items-start gap-3 rounded-xl border border-yimory-border/80 bg-yimory-bg/50 p-3 text-xs"
                      >
                        {proof.proof_url && (
                          <a
                            href={proof.proof_url}
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 overflow-hidden rounded-lg border border-yimory-border bg-white"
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
                            <span className="font-medium text-yimory-ink">
                              เวอร์ชัน v{proof.version}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                proof.status === 'APPROVED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : proof.status === 'REVISION'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-purple-100 text-purple-800'
                              }`}
                            >
                              {proof.status === 'APPROVED'
                                ? 'ลูกค้ายืนยันแบบแล้ว'
                                : proof.status === 'REVISION'
                                  ? 'ลูกค้าขอแก้ไข'
                                  : 'รอลูกค้าตรวจแบบ'}
                            </span>
                          </div>
                          {proof.customer_feedback && (
                            <p className="mt-1 whitespace-pre-wrap rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-yimory-ink">
                              “{proof.customer_feedback}”
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Files Manifest */}
              <div className="card-minimal p-4">
                <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-yimory-muted">
                  รายการไฟล์ที่จะรวมใน ZIP ({detail.uploads.length}/{detail.slots.length})
                </h3>
                <div className="divide-y divide-yimory-border/60 text-xs">
                  {detail.slots.map((slot) => {
                    const u = uploadsBySlotId.get(slot.id);
                    const isLowRes = Boolean(
                      u &&
                        ((u.width && u.width < LOW_RES_THRESHOLD_PX) ||
                          (u.height && u.height < LOW_RES_THRESHOLD_PX)),
                    );
                    const isDup = Boolean(u && duplicateHashes.has(u.file_hash));

                    return (
                      <div
                        key={slot.id}
                        className="flex items-center justify-between gap-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-yimory-ink">
                            {String(slot.sort_order).padStart(2, '0')} • {slot.label_display}
                          </div>
                          <div className="truncate font-mono text-[11px] text-yimory-muted">
                            {u ? u.renamed_filename : 'ยังไม่ได้อัปโหลด'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-right">
                          {u ? (
                            <>
                              {(isLowRes || isDup) && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900"
                                  title={[
                                    isLowRes ? 'ความละเอียดต่ำกว่า 800px' : '',
                                    isDup ? 'รูปซ้ำในออเดอร์นี้' : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' • ')}
                                >
                                  <AlertTriangle className="h-3 w-3" />
                                  {isLowRes && isDup
                                    ? 'เล็ก+ซ้ำ'
                                    : isLowRes
                                      ? 'ต่ำกว่า 800px'
                                      : 'รูปซ้ำ'}
                                </span>
                              )}
                              <span className="text-[11px] text-yimory-muted">
                                {u.width && u.height ? `${u.width}×${u.height}` : '-'} •{' '}
                                {(u.file_size_bytes / (1024 * 1024)).toFixed(2)} MB
                              </span>
                            </>
                          ) : (
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-500">
                              ว่าง
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Danger Zone: ล้างไฟล์รูปคืนพื้นที่ R2 / ลบออเดอร์ */}
              <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
                <h3 className="text-xs font-medium uppercase tracking-wider text-rose-800">
                  จัดการพื้นที่จัดเก็บ (Cloudflare R2) และลบออเดอร์
                </h3>
                <p className="mt-1 text-[11px] leading-relaxed text-rose-900/80">
                  เมื่อส่งมอบงานและ Export ZIP เรียบร้อยแล้ว แอดมินสามารถลบไฟล์รูปออกจาก R2 เพื่อคืนพื้นที่ได้ทันที
                  (หากไม่ลบ ระบบจะลบอัตโนมัติหลัง 60 วัน)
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
                        (detail.uploads.length === 0 && (detail.proofs ?? []).length === 0)
                      }
                      onClick={() => setDeleteModeConfirm('files_only')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-medium text-amber-900 transition hover:scale-[1.02] hover:bg-amber-50 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ล้างเฉพาะไฟล์รูปบน R2 (เก็บประวัติออเดอร์)
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setDeleteModeConfirm('full')}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:scale-[1.02] hover:bg-rose-700 active:scale-[0.96] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ลบออเดอร์นี้ทั้งหมด
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl border border-rose-300 bg-white p-3 text-xs">
                    <p className="font-medium text-rose-900">
                      {deleteModeConfirm === 'files_only'
                        ? `ยืนยันล้างไฟล์รูปและดราฟต์ทั้งหมดของ ${orderCode} ออกจาก Cloudflare R2?`
                        : `ยืนยันลบออเดอร์ ${orderCode} พร้อมไฟล์รูปทั้งหมดถาวร?`}
                    </p>
                    <p className="mt-1 text-[11px] text-yimory-muted">
                      การลบนี้ไม่สามารถกู้คืนได้ กรุณาตรวจสอบว่าได้ Export ZIP เก็บไว้แล้ว
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => setDeleteModeConfirm(null)}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete()}
                        className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-rose-700 active:scale-[0.96] disabled:opacity-50"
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
