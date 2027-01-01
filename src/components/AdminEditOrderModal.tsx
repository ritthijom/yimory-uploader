import {
  AlertTriangle,
  Check,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { patchAdminOrder } from '../lib/api';
import { loadBillSettings } from '../lib/bill';
import {
  extractOrderEconomics,
  toEconomicsFieldValues,
  type OrderPaymentMethod,
} from '../lib/economics';
import {
  calculateFrame4x6Summary,
  isUnlimitedPairProduct,
  resolveProductBasePrice,
} from '../lib/pairPricing';
import {
  ORDER_CHANNEL_OPTIONS,
  type AdminOrderListItem,
  type OrderChannel,
  type Product,
} from '../types/domain';
import { WarmSelect } from './WarmSelect';

interface EditableExistingItem {
  orderCode: string;
  originalProductId: string;
  productId: string;
  itemLabel: string;
  uploadCount: number;
  initialFrameCount: number;
}

interface NewAddedItem {
  id: string;
  productId: string;
  itemLabel: string;
  initialFrameCount: number;
}

function normalizeChannelValue(ch: string): OrderChannel {
  const up = (ch || '').toUpperCase();
  if (up === 'FACEBOOK') return 'FB';
  if (up === 'SHOPEE') return 'SP';
  if (up === 'FB' || up === 'LINE' || up === 'SP' || up === 'TM' || up === 'DIRECT') {
    return up;
  }
  return 'FB';
}

interface AdminEditOrderModalProps {
  jwt: string;
  order: AdminOrderListItem;
  products: Product[];
  onClose: () => void;
  onSaved: (orderCode: string) => Promise<void>;
}

export function AdminEditOrderModal({
  jwt,
  order,
  products,
  onClose,
  onSaved,
}: AdminEditOrderModalProps) {
  const initialEcon = extractOrderEconomics(order, products);

  const [existingItems, setExistingItems] = useState<EditableExistingItem[]>(() => {
    if (order.bundle_items && order.bundle_items.length >= 2) {
      return order.bundle_items.map((bi, idx) => ({
        orderCode: bi.order_code,
        originalProductId: bi.product_id,
        productId: bi.product_id,
        itemLabel: bi.item_label ?? '',
        uploadCount: bi.upload_count,
        initialFrameCount:
          idx === 0
            ? parseInt(order.field_values?.initial_frame_count ?? '', 10) || 2
            : 2,
      }));
    }
    return [
      {
        orderCode: order.order_code,
        originalProductId: order.product_id,
        productId: order.product_id,
        itemLabel: order.field_values?._bundle_label ?? '',
        uploadCount: order.upload_count,
        initialFrameCount: parseInt(order.field_values?.initial_frame_count ?? '', 10) || 2,
      },
    ];
  });

  const [addedItems, setAddedItems] = useState<NewAddedItem[]>([]);
  const [customerName, setCustomerName] = useState(order.customer_name ?? '');
  const [channel, setChannel] = useState<OrderChannel>(() => normalizeChannelValue(order.channel));
  const [externalRef, setExternalRef] = useState(order.external_ref ?? '');
  const [customerNote, setCustomerNote] = useState(order.customer_note ?? '');

  // Economics fields
  const [subtotal, setSubtotal] = useState<number>(initialEcon.subtotal);
  const [shippingFee, setShippingFee] = useState<number>(initialEcon.shippingFee);
  const [discount, setDiscount] = useState<number>(initialEcon.discount);
  const [codFee, setCodFee] = useState<number>(initialEcon.codFee);
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>(initialEcon.paymentMethod);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const anyProductChangedWithUploads = existingItems.some(
    (it) => it.productId !== it.originalProductId && it.uploadCount > 0,
  );
  const totalItemsCount = existingItems.length + addedItems.length;
  const grandTotal = Math.max(
    0,
    subtotal + shippingFee + (paymentMethod === 'COD' ? codFee : 0) - discount,
  );

  const recomputeSuggestedSubtotal = (
    nextExisting: EditableExistingItem[],
    nextAdded: NewAddedItem[],
  ) => {
    let sum = 0;
    for (const it of [...nextExisting, ...nextAdded]) {
      const p = products.find((prod) => prod.id === it.productId);
      if (!p) continue;
      if (isUnlimitedPairProduct(p)) {
        sum += calculateFrame4x6Summary(it.initialFrameCount || 2, p).promoPrice;
      } else {
        sum += resolveProductBasePrice(p);
      }
    }
    setSubtotal(sum);
  };

  const handleChangeExistingProduct = (orderCodeKey: string, nextProductId: string) => {
    setExistingItems((prev) => {
      const next = prev.map((it) =>
        it.orderCode === orderCodeKey ? { ...it, productId: nextProductId } : it,
      );
      recomputeSuggestedSubtotal(next, addedItems);
      return next;
    });
  };

  const handleAddExtraPiece = () => {
    const defaultId = existingItems[0]?.productId || products[0]?.id || '';
    const nextAdded: NewAddedItem[] = [
      ...addedItems,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: defaultId,
        itemLabel: '',
        initialFrameCount: 2,
      },
    ];
    setAddedItems(nextAdded);
    recomputeSuggestedSubtotal(existingItems, nextAdded);
  };

  const handleRemoveAddedPiece = (id: string) => {
    const nextAdded = addedItems.filter((a) => a.id !== id);
    setAddedItems(nextAdded);
    recomputeSuggestedSubtotal(existingItems, nextAdded);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);

    try {
      const primaryEdit = existingItems[0];
      const primaryProd = products.find((p) => p.id === primaryEdit.productId) ?? null;

      const fieldValuesPatch: Record<string, string> = {
        ...toEconomicsFieldValues({
          subtotal,
          shippingFee,
          discount,
          codFee: paymentMethod === 'COD' ? codFee : 0,
          grandTotal,
          paymentMethod,
        }),
      };

      if (totalItemsCount >= 2 && primaryEdit.itemLabel.trim()) {
        fieldValuesPatch._bundle_label = primaryEdit.itemLabel.trim();
      }

      const siblingUpdates = existingItems.slice(1).map((sib) => {
        const sibProd = products.find((p) => p.id === sib.productId) ?? null;
        return {
          order_code: sib.orderCode,
          product_id: sib.productId,
          item_label: sib.itemLabel.trim() || null,
          initial_frame_count: isUnlimitedPairProduct(sibProd)
            ? Math.max(2, Math.ceil((sib.initialFrameCount || 2) / 2) * 2)
            : undefined,
        };
      });

      const addPayload = addedItems
        .filter((a) => Boolean(a.productId))
        .map((a) => {
          const p = products.find((prod) => prod.id === a.productId) ?? null;
          return {
            product_id: a.productId,
            item_label: a.itemLabel.trim() || null,
            initial_frame_count: isUnlimitedPairProduct(p)
              ? Math.max(2, Math.ceil((a.initialFrameCount || 2) / 2) * 2)
              : undefined,
          };
        });

      await patchAdminOrder(jwt, order.order_code, {
        product_id: primaryEdit.productId,
        initial_frame_count: isUnlimitedPairProduct(primaryProd)
          ? Math.max(2, Math.ceil((primaryEdit.initialFrameCount || 2) / 2) * 2)
          : undefined,
        channel,
        customer_name: customerName.trim() || null,
        external_ref: externalRef.trim() || null,
        customer_note: customerNote.trim() || null,
        field_values: fieldValuesPatch,
        ...(siblingUpdates.length > 0 ? { bundle_item_updates: siblingUpdates } : {}),
        ...(addPayload.length > 0 ? { add_bundle_items: addPayload } : {}),
      });

      await onSaved(order.order_code);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'บันทึกการแก้ไขออเดอร์ไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={() => !saving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={`แก้ไขออเดอร์ ${order.order_code}`}
    >
      <div
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF6F4] px-2.5 py-0.5 text-[11px] font-bold text-[#C65137]">
              <Pencil className="h-3 w-3" />
              แก้ไขออเดอร์
            </div>
            <h2 className="mt-1 text-lg font-bold text-[#302D2B]">{order.order_code}</h2>
            <p className="text-xs text-[#78726D]">
              เปลี่ยนสินค้า เพิ่มชิ้นงาน หรือแก้ข้อมูลได้โดยลูกค้ายังใช้ลิงก์เดิมต่อได้ทันที
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="ปิด"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#78726D] hover:bg-[#F5F3F0]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Existing Product Items */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-[#302D2B]">
              สินค้าในออเดอร์ ({totalItemsCount} ชิ้น)
            </label>

            {existingItems.map((item, idx) => {
              const prod = products.find((p) => p.id === item.productId) ?? null;
              const isChanged = item.productId !== item.originalProductId;
              const isUnlim = isUnlimitedPairProduct(prod);

              return (
                <div
                  key={item.orderCode}
                  className={`space-y-2.5 rounded-2xl border p-3.5 ${
                    isChanged
                      ? 'border-[#C65137]/50 bg-[#FDF6F4]/60'
                      : 'border-[#EAE8E5] bg-[#FAF9F7]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#302D2B] px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {totalItemsCount >= 2 ? `ชิ้นที่ ${idx + 1}` : 'สินค้าหลัก'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {item.uploadCount > 0 && (
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#5A544F] ring-1 ring-[#EAE8E5]">
                          มีรูปแล้ว {item.uploadCount} รูป
                        </span>
                      )}
                      {isChanged && (
                        <span className="rounded-full bg-[#C65137] px-2 py-0.5 text-[10.5px] font-bold text-white">
                          เปลี่ยนสินค้า
                        </span>
                      )}
                    </div>
                  </div>

                  <WarmSelect
                    value={item.productId}
                    onChange={(val) => handleChangeExistingProduct(item.orderCode, val)}
                    title={`เลือกสินค้าชิ้นที่ ${idx + 1}`}
                    options={products.map((p) => ({
                      value: p.id,
                      label: p.name,
                      badge: `฿${resolveProductBasePrice(p).toLocaleString('th-TH')}`,
                    }))}
                  />

                  {totalItemsCount >= 2 && (
                    <input
                      type="text"
                      value={item.itemLabel}
                      onChange={(e) =>
                        setExistingItems((prev) =>
                          prev.map((x) =>
                            x.orderCode === item.orderCode
                              ? { ...x, itemLabel: e.target.value }
                              : x,
                          ),
                        )
                      }
                      placeholder="ป้ายกำกับชิ้นงาน (ไม่บังคับ) เช่น น้องคนโต"
                      className="input-minimal bg-white py-2 text-xs"
                    />
                  )}

                  {isUnlim && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-[11px] font-semibold text-[#78726D]">
                        จำนวนกรอบตั้งต้น:
                      </span>
                      {[2, 4, 6, 8, 10].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => {
                            setExistingItems((prev) => {
                              const next = prev.map((x) =>
                                x.orderCode === item.orderCode
                                  ? { ...x, initialFrameCount: cnt }
                                  : x,
                              );
                              recomputeSuggestedSubtotal(next, addedItems);
                              return next;
                            });
                          }}
                          className={`min-h-[30px] rounded-full border px-2.5 text-[11px] font-semibold ${
                            item.initialFrameCount === cnt
                              ? 'border-[#C65137] bg-[#C65137] text-white'
                              : 'border-[#EAE8E5] bg-white text-[#302D2B]'
                          }`}
                        >
                          {cnt} กรอบ
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Newly Added Extra Pieces */}
            {addedItems.map((added, idx) => {
              const prod = products.find((p) => p.id === added.productId) ?? null;
              return (
                <div
                  key={added.id}
                  className="space-y-2.5 rounded-2xl border border-dashed border-[#C65137]/50 bg-[#FFF9F6] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#C65137] px-2.5 py-0.5 text-[11px] font-bold text-white">
                      + เพิ่มชิ้นที่ {existingItems.length + idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAddedPiece(added.id)}
                      className="inline-flex min-h-[30px] items-center gap-1 rounded-full px-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ลบ
                    </button>
                  </div>

                  <WarmSelect
                    value={added.productId}
                    onChange={(val) => {
                      const nextAdded = addedItems.map((a) =>
                        a.id === added.id ? { ...a, productId: val } : a,
                      );
                      setAddedItems(nextAdded);
                      recomputeSuggestedSubtotal(existingItems, nextAdded);
                    }}
                    title="เลือกสินค้าที่เพิ่ม"
                    options={products.map((p) => ({
                      value: p.id,
                      label: p.name,
                      badge: `฿${resolveProductBasePrice(p).toLocaleString('th-TH')}`,
                    }))}
                  />

                  <input
                    type="text"
                    value={added.itemLabel}
                    onChange={(e) =>
                      setAddedItems((prev) =>
                        prev.map((a) =>
                          a.id === added.id ? { ...a, itemLabel: e.target.value } : a,
                        ),
                      )
                    }
                    placeholder="ป้ายกำกับชิ้นงาน (ไม่บังคับ) เช่น ชิ้นที่ 2"
                    className="input-minimal bg-white py-2 text-xs"
                  />

                  {isUnlimitedPairProduct(prod) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#78726D]">จำนวนกรอบ:</span>
                      {[2, 4, 6, 8].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => {
                            const nextAdded = addedItems.map((a) =>
                              a.id === added.id ? { ...a, initialFrameCount: cnt } : a,
                            );
                            setAddedItems(nextAdded);
                            recomputeSuggestedSubtotal(existingItems, nextAdded);
                          }}
                          className={`min-h-[28px] rounded-full border px-2.5 text-[11px] font-semibold ${
                            added.initialFrameCount === cnt
                              ? 'border-[#C65137] bg-[#C65137] text-white'
                              : 'border-[#EAE8E5] bg-white text-[#302D2B]'
                          }`}
                        >
                          {cnt} กรอบ
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={handleAddExtraPiece}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#C65137]/55 bg-[#FDF6F4]/60 px-4 text-xs font-bold text-[#C65137] transition hover:bg-[#FDF6F4]"
            >
              <Plus className="h-4 w-4" />
              เพิ่มชิ้นงานอีกชิ้นในออเดอร์นี้ (ลูกค้าใช้ลิงก์เดิมต่อได้)
            </button>

            {anyProductChangedWithUploads && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  ชิ้นงานที่เปลี่ยนสินค้ามีรูปอัปโหลดไว้แล้ว ระบบจะล้างรูปของชิ้นนั้นเพื่อให้ลูกค้าส่งใหม่ให้ตรงช่องของสินค้าใหม่ (ลิงก์เดิมยังใช้ได้ทันที)
                </span>
              </div>
            )}
          </div>

          {/* Customer Name & Channel */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#302D2B]">ชื่อลูกค้า</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="ชื่อเล่นหรือชื่อแชท"
                className="input-minimal py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#302D2B]">ช่องทาง</label>
              <WarmSelect
                value={channel}
                onChange={(val) => setChannel(val as OrderChannel)}
                title="เลือกช่องทางสั่งซื้อ"
                compact
                options={ORDER_CHANNEL_OPTIONS.map((c) => ({ value: c.value, label: c.label }))}
              />
            </div>
          </div>

          {/* Economics */}
          <div className="rounded-2xl border border-[#EAE8E5] bg-[#FAF9F7] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#302D2B]">ยอดเงินออเดอร์ (สถิติ)</span>
              <span className="rounded-full bg-[#E5F6ED] px-2.5 py-0.5 text-xs font-bold text-[#146145] tabular-nums">
                {paymentMethod === 'COD' ? 'เก็บปลายทาง' : 'สุทธิ'} ฿{grandTotal.toLocaleString('th-TH')}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">
                  ราคาสินค้า
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={subtotal === 0 ? '' : String(subtotal)}
                  onChange={(e) =>
                    setSubtotal(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                  }
                  className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">ค่าส่ง</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={shippingFee === 0 ? '' : String(shippingFee)}
                  onChange={(e) =>
                    setShippingFee(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                  }
                  className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">ส่วนลด</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={discount === 0 ? '' : String(discount)}
                  onChange={(e) =>
                    setDiscount(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                  }
                  className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <div className="inline-flex rounded-full border border-[#EAE8E5] bg-white p-0.5">
                {(['TRANSFER', 'COD'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(pm);
                      if (pm === 'COD' && codFee === 0) {
                        const defCod = loadBillSettings().defaultCodFee;
                        if (defCod > 0) setCodFee(defCod);
                      }
                    }}
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                      paymentMethod === pm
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
            </div>

            {paymentMethod === 'COD' && (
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
                      value={codFee === 0 ? '' : String(codFee)}
                      onChange={(e) =>
                        setCodFee(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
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
                      onClick={() => setCodFee(fee)}
                      className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition ${
                        codFee === fee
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
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#302D2B]">
                อ้างอิงภายนอก
              </label>
              <input
                type="text"
                value={externalRef}
                onChange={(e) => setExternalRef(e.target.value)}
                placeholder="เลข Shopee / ชื่อเฟซบุ๊ก"
                className="input-minimal py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#302D2B]">หมายเหตุ</label>
              <input
                type="text"
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="หมายเหตุเพิ่มเติม"
                className="input-minimal py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[48px] flex-1 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] hover:bg-[#F7F6F4]"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[48px] flex-[2] items-center justify-center gap-2 rounded-full bg-[#C65137] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#AE422A] disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังบันทึก...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  บันทึกการแก้ไข
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
