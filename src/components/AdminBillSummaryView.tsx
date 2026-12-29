import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Link2,
  Loader2,
  PencilLine,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createAdminOrder, patchAdminOrder } from '../lib/api';
import {
  buildBillMessage,
  buildDefaultItemFromOrder,
  calculateBillTotals,
  formatBaht,
  getPaymentMethodLabel,
  loadBillSettings,
  parseOrderBill,
  PAYMENT_METHOD_OPTIONS,
  saveBillSettings,
  serializeOrderBill,
  type BillItem,
  type BillPaymentMethod,
  type BillSettings,
  type SavedOrderBill,
} from '../lib/bill';
import {
  ORDER_CHANNEL_OPTIONS,
  type AdminOrderListItem,
  type OrderChannel,
  type Product,
} from '../types/domain';

interface AdminBillSummaryViewProps {
  jwt: string;
  products: Product[];
  orders: AdminOrderListItem[];
  cachedLinks: Record<string, string>;
  initialOrderCode: string | null;
  onClearInitialOrder: () => void;
  onOrderBillSaved: (orderCode: string, updatedFieldValues: Record<string, string>) => void;
  onOrderCreatedWithBill: (result: {
    orderCode: string;
    uploadPath: string;
    fullUrl: string;
  }) => Promise<void>;
}

type OrderLinkMode = 'existing' | 'create';

function getTodayDateString(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function AdminBillSummaryView({
  jwt,
  products,
  orders,
  cachedLinks,
  initialOrderCode,
  onClearInitialOrder,
  onOrderBillSaved,
  onOrderCreatedWithBill,
}: AdminBillSummaryViewProps) {
  const [settings, setSettings] = useState<BillSettings>(() => loadBillSettings());
  const [linkMode, setLinkMode] = useState<OrderLinkMode>('existing');
  const [selectedOrderCode, setSelectedOrderCode] = useState<string>('');
  const [orderSearch, setOrderSearch] = useState<string>('');

  // Quick-create order fields (when linkMode === 'create')
  const [newProductId, setNewProductId] = useState<string>(products[0]?.id ?? '');
  const [newChannel, setNewChannel] = useState<OrderChannel>('FB');
  const [newCustomerName, setNewCustomerName] = useState<string>('');
  const [newOrderDate, setNewOrderDate] = useState<string>(() => getTodayDateString());

  // Bill fields
  const [items, setItems] = useState<BillItem[]>([
    { id: 1, name: 'กรอบ 12 เดือน', qty: 1, price: 450 },
  ]);
  const [shippingFee, setShippingFee] = useState<number>(() => loadBillSettings().defaultShipping);
  const [discount, setDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<BillPaymentMethod>('TRANSFER');
  const [codFee, setCodFee] = useState<number>(() => loadBillSettings().defaultCodFee);
  const [note, setNote] = useState<string>('');
  const [includeUploadLink, setIncludeUploadLink] = useState<boolean>(false);

  // Preview & editing
  const [customMessage, setCustomMessage] = useState<string>('');
  const [isCustomEdited, setIsCustomEdited] = useState<boolean>(false);
  const [isEditingMessage, setIsEditingMessage] = useState<boolean>(false);
  const [showBankEditor, setShowBankEditor] = useState<boolean>(false);

  // Action states
  const [saving, setSaving] = useState<boolean>(false);
  const [copiedOnly, setCopiedOnly] = useState<boolean>(false);
  const [saveBanner, setSaveBanner] = useState<{
    message: string;
    uploadUrl?: string;
  } | null>(null);
  const [copiedUploadUrl, setCopiedUploadUrl] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Ensure default product for create mode
  useEffect(() => {
    if (!newProductId && products.length > 0) {
      setNewProductId(products[0].id);
    }
  }, [newProductId, products]);

  // Persist bank/footer settings to localStorage
  useEffect(() => {
    saveBillSettings(settings);
  }, [settings]);

  // Selected order object
  const selectedOrder = useMemo(
    () => orders.find((o) => o.order_code === selectedOrderCode) ?? null,
    [orders, selectedOrderCode],
  );

  // Hydrate bill form from an order
  const loadOrderIntoForm = (order: AdminOrderListItem) => {
    setLinkMode('existing');
    setSelectedOrderCode(order.order_code);
    setErrorMsg(null);
    setSaveBanner(null);

    const saved = parseOrderBill(order.field_values);
    if (saved) {
      setItems(saved.items);
      setShippingFee(saved.shippingFee);
      setDiscount(saved.discount);
      setPaymentMethod(saved.paymentMethod);
      setCodFee(saved.codFee);
      setNote(saved.note);
      setIncludeUploadLink(saved.includeUploadLink);
    } else {
      const def = buildDefaultItemFromOrder(order, products);
      setItems([{ id: Date.now(), name: def.name, qty: 1, price: 450 }]);
      setShippingFee(settings.defaultShipping);
      setDiscount(0);
      setPaymentMethod(order.channel === 'SP' || order.channel === 'SHOPEE' ? 'SHOPEE_PAY' : 'TRANSFER');
      setCodFee(settings.defaultCodFee);
      setNote(def.note);
      setIncludeUploadLink(false);
    }
    setIsCustomEdited(false);
    setIsEditingMessage(false);
  };

  // Respond to 1-click "สรุปยอด" triggered from Orders list or Drawer
  useEffect(() => {
    if (!initialOrderCode) return;
    const match = orders.find((o) => o.order_code === initialOrderCode);
    if (match) {
      loadOrderIntoForm(match);
    }
    onClearInitialOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOrderCode, orders]);

  const selectedOrderLink = useMemo(() => {
    if (!selectedOrder) return null;
    const path = selectedOrder.upload_link_path || cachedLinks[selectedOrder.order_code];
    if (!path) return null;
    return `${window.location.origin}${path}`;
  }, [selectedOrder, cachedLinks]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return orders.slice(0, 40);
    return orders
      .filter((o) => {
        const hay = `${o.order_code} ${o.customer_name ?? ''} ${o.products?.name ?? ''} ${o.external_ref ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [orders, orderSearch]);

  const totals = useMemo(
    () =>
      calculateBillTotals({
        items,
        shippingFee,
        discount,
        paymentMethod,
        codFee,
      }),
    [items, shippingFee, discount, paymentMethod, codFee],
  );

  const previewUploadLink = useMemo(() => {
    if (!includeUploadLink) return null;
    if (linkMode === 'existing') return selectedOrderLink;
    return '(ระบบจะแนบลิงก์ส่งรูปให้อัตโนมัติหลังกดสร้างออเดอร์)';
  }, [includeUploadLink, linkMode, selectedOrderLink]);

  const generatedMessage = useMemo(
    () =>
      buildBillMessage({
        items,
        shippingFee,
        discount,
        paymentMethod,
        codFee,
        note,
        settings,
        uploadLink: previewUploadLink,
        orderCode: selectedOrder?.order_code ?? null,
      }),
    [items, shippingFee, discount, paymentMethod, codFee, note, settings, previewUploadLink, selectedOrder],
  );

  const finalMessage = isCustomEdited ? customMessage : generatedMessage;

  const handleAddItem = (presetName = '', presetPrice = 450) => {
    setItems((prev) => {
      // If there's a single empty row, fill it directly instead of adding blank clutter
      if (prev.length === 1 && !prev[0].name.trim() && presetName) {
        return [{ ...prev[0], name: presetName, price: presetPrice }];
      }
      return [
        ...prev,
        { id: Date.now() + Math.random(), name: presetName, qty: 1, price: presetPrice },
      ];
    });
    setIsCustomEdited(false);
  };

  const handleUpdateItem = (id: number, patch: Partial<BillItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    setIsCustomEdited(false);
  };

  const handleRemoveItem = (id: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
    setIsCustomEdited(false);
  };

  const handleResetForm = () => {
    setItems([{ id: Date.now(), name: '', qty: 1, price: 0 }]);
    setShippingFee(settings.defaultShipping);
    setDiscount(0);
    setPaymentMethod('TRANSFER');
    setCodFee(settings.defaultCodFee);
    setNote('');
    setIncludeUploadLink(false);
    setIsCustomEdited(false);
    setIsEditingMessage(false);
    setCustomMessage('');
    setSaveBanner(null);
    setErrorMsg(null);
    if (linkMode === 'create') {
      setNewCustomerName('');
    }
  };

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      window.prompt('คัดลอกข้อความสรุปยอดส่งลูกค้า:', text);
      return true;
    }
  };

  const handleCopyOnly = async () => {
    setErrorMsg(null);
    const ok = await copyTextSafe(finalMessage);
    if (ok) {
      setCopiedOnly(true);
      setTimeout(() => setCopiedOnly(false), 2400);
    }
  };

  const handleSaveAndCopy = async () => {
    setErrorMsg(null);
    setSaveBanner(null);

    const validItems = items.filter((i) => i.name.trim());
    if (validItems.length === 0) {
      setErrorMsg('กรุณาระบุชื่อสินค้าอย่างน้อย 1 รายการ');
      return;
    }

    const billPayload: SavedOrderBill = {
      items: validItems,
      shippingFee: Math.max(0, shippingFee),
      discount: Math.max(0, discount),
      paymentMethod,
      codFee: Math.max(0, codFee),
      note: note.trim(),
      includeUploadLink,
      grandTotal: totals.grandTotal,
      updatedAt: new Date().toISOString(),
    };

    const serializedFields = serializeOrderBill(billPayload);

    // Case 1: Quick bill without linking to any order -> copy directly
    if (linkMode === 'existing' && !selectedOrder) {
      await handleCopyOnly();
      setSaveBanner({ message: 'คัดลอกข้อความสรุปยอดเรียบร้อยแล้ว! วางส่งในแชทได้เลย' });
      return;
    }

    setSaving(true);
    try {
      if (linkMode === 'create') {
        if (!newProductId) {
          setErrorMsg('กรุณาเลือกสินค้า (Template) สำหรับเปิดออเดอร์ใหม่');
          return;
        }
        const created = await createAdminOrder(jwt, {
          productId: newProductId,
          channel: newChannel,
          orderDate: newOrderDate || undefined,
          customerName: newCustomerName.trim() || undefined,
          customerNote: note.trim() || undefined,
          fieldValues: serializedFields,
        });

        const fullUrl = `${window.location.origin}${created.uploadPath}`;
        const messageToCopy = isCustomEdited
          ? customMessage.replace('(ระบบจะแนบลิงก์ส่งรูปให้อัตโนมัติหลังกดสร้างออเดอร์)', fullUrl)
          : buildBillMessage({
              items: validItems,
              shippingFee,
              discount,
              paymentMethod,
              codFee,
              note,
              settings,
              uploadLink: includeUploadLink ? fullUrl : null,
              orderCode: created.order.order_code,
            });

        await copyTextSafe(messageToCopy);
        await onOrderCreatedWithBill({
          orderCode: created.order.order_code,
          uploadPath: created.uploadPath,
          fullUrl,
        });

        // Switch smoothly into linked mode for the newly created order
        setLinkMode('existing');
        setSelectedOrderCode(created.order.order_code);
        setSaveBanner({
          message: `สร้างออเดอร์ ${created.order.order_code} + บันทึกบิลและคัดลอกเรียบร้อย!`,
          uploadUrl: fullUrl,
        });
      } else if (selectedOrder) {
        const { order: updatedOrder } = await patchAdminOrder(jwt, selectedOrder.order_code, {
          field_values: serializedFields,
        });
        onOrderBillSaved(selectedOrder.order_code, updatedOrder.field_values);
        await copyTextSafe(finalMessage);
        setSaveBanner({
          message: `บันทึกบิลลงออเดอร์ ${selectedOrder.order_code} และคัดลอกเรียบร้อย!`,
          uploadUrl: selectedOrderLink ?? undefined,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถบันทึกบิลลงระบบได้');
    } finally {
      setSaving(false);
    }
  };

  const recentBilledOrders = useMemo(
    () =>
      orders
        .map((order) => ({ order, bill: parseOrderBill(order.field_values) }))
        .filter((entry): entry is { order: AdminOrderListItem; bill: SavedOrderBill } => Boolean(entry.bill))
        .slice(0, 6),
    [orders],
  );

  const primaryButtonLabel =
    linkMode === 'create'
      ? 'สร้างออเดอร์ + บันทึก & คัดลอกบิล'
      : selectedOrder
        ? 'บันทึกเข้าออเดอร์ + คัดลอกบิล'
        : 'คัดลอกข้อความสรุปยอด';

  return (
    <div className="space-y-5">
      {/* Top Order Link / Create Bar */}
      <div className="card-minimal p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-yimory-coral-soft text-yimory-coral">
              <Link2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-yimory-ink">
                ผูกบิลกับออเดอร์ส่งรูป
              </h2>
              <p className="text-xs text-yimory-muted">
                บันทึกยอดลงออเดอร์เดิม หรือเปิดออเดอร์ใหม่พร้อมแนบลิงก์ส่งรูปในทีเดียว
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-yimory-sand/80 p-1 sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setLinkMode('existing');
                setErrorMsg(null);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition ${
                linkMode === 'existing'
                  ? 'bg-white text-yimory-ink shadow-sm'
                  : 'text-yimory-muted hover:text-yimory-ink'
              }`}
            >
              ออเดอร์ที่มีอยู่
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkMode('create');
                setIncludeUploadLink(true);
                setErrorMsg(null);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition ${
                linkMode === 'create'
                  ? 'bg-white text-yimory-coral shadow-sm'
                  : 'text-yimory-muted hover:text-yimory-ink'
              }`}
            >
              + เปิดออเดอร์ใหม่
            </button>
          </div>
        </div>

        {linkMode === 'existing' ? (
          <div className="mt-4 space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="พิมพ์ค้นหารหัสออเดอร์ / ชื่อลูกค้า..."
                  className="input-minimal py-2.5 text-sm"
                />
              </div>
              <div className="sm:col-span-7">
                <select
                  value={selectedOrderCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    if (!code) {
                      setSelectedOrderCode('');
                      setIncludeUploadLink(false);
                      return;
                    }
                    const match = orders.find((o) => o.order_code === code);
                    if (match) loadOrderIntoForm(match);
                  }}
                  className="input-minimal py-2.5 text-sm"
                >
                  <option value="">— ไม่ผูกออเดอร์ (สรุปยอดด่วนอย่างเดียว) —</option>
                  {filteredOrders.map((o) => {
                    const saved = parseOrderBill(o.field_values);
                    return (
                      <option key={o.id} value={o.order_code}>
                        {o.order_code} • {o.customer_name || 'ไม่ระบุชื่อ'} • {o.products?.name ?? ''}
                        {saved ? ` [บิล ฿${formatBaht(saved.grandTotal)}]` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {selectedOrder && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-yimory-coral/35 bg-yimory-coral-soft/50 px-3.5 py-2.5 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-yimory-ink">
                    {selectedOrder.order_code}
                  </span>
                  <span className="text-yimory-brown">
                    {selectedOrder.customer_name || 'ไม่ระบุชื่อลูกค้า'}
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-yimory-muted">
                    {selectedOrder.channel}
                  </span>
                  {parseOrderBill(selectedOrder.field_values) && (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                      บันทึกบิลไว้แล้ว
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOrderCode('');
                    setIncludeUploadLink(false);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-yimory-muted hover:text-yimory-coral"
                >
                  <X className="h-3.5 w-3.5" />
                  ยกเลิกการผูก
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border border-yimory-coral/30 bg-yimory-coral-soft/35 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                สินค้า (Template)
              </label>
              <select
                value={newProductId}
                onChange={(e) => {
                  const id = e.target.value;
                  setNewProductId(id);
                  const prod = products.find((p) => p.id === id);
                  if (prod && items.length === 1 && (!items[0].name.trim() || items[0].name === 'กรอบ 12 เดือน')) {
                    setItems([{ ...items[0], name: prod.name }]);
                    setIsCustomEdited(false);
                  }
                }}
                className="input-minimal bg-white py-2 text-sm"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                ช่องทางสั่งซื้อ
              </label>
              <select
                value={newChannel}
                onChange={(e) => {
                  const ch = e.target.value as OrderChannel;
                  setNewChannel(ch);
                  if (ch === 'SP' || ch === 'SHOPEE') {
                    setPaymentMethod('SHOPEE_PAY');
                    setIsCustomEdited(false);
                  }
                }}
                className="input-minimal bg-white py-2 text-sm"
              >
                {ORDER_CHANNEL_OPTIONS.map((ch) => (
                  <option key={ch.value} value={ch.value}>
                    {ch.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                ชื่อลูกค้า (แชท/ชื่อเล่น)
              </label>
              <input
                type="text"
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
                placeholder="เช่น คุณเมย์"
                className="input-minimal bg-white py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-yimory-ink">
                วันที่เปิดงาน
              </label>
              <input
                type="date"
                value={newOrderDate}
                onChange={(e) => setNewOrderDate(e.target.value)}
                className="input-minimal bg-white py-2 text-sm"
              />
            </div>
          </div>
        )}
      </div>

      {/* Main 2-Column Workspace: Left Form + Right Live Dark Preview */}
      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left: สร้างบิลขาย Form */}
        <div className="card-minimal space-y-5 p-4 sm:p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-yimory-border/80 pb-3.5">
            <div className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-yimory-coral" />
              <h2 className="text-base sm:text-lg font-semibold text-yimory-ink">
                สร้างบิลขาย
              </h2>
            </div>
            <button
              type="button"
              onClick={handleResetForm}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium text-yimory-muted transition hover:bg-yimory-sand hover:text-yimory-ink active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ล้างฟอร์ม
            </button>
          </div>

          {/* Quick Add Product Chips */}
          {products.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium text-yimory-muted">
                แตะเพิ่มสินค้าด่วน:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddItem(p.name, 450)}
                    className="rounded-full border border-yimory-border bg-yimory-bg px-3 py-1.5 text-xs font-medium text-yimory-ink transition hover:border-yimory-coral hover:bg-yimory-coral-soft active:scale-95"
                  >
                    + {p.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* รายการสินค้า */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-yimory-ink">รายการสินค้า</span>
              <button
                type="button"
                onClick={() => handleAddItem('', 450)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-yimory-coral-soft px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-yimory-coral transition hover:bg-yimory-coral hover:text-white active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มรายการ
              </button>
            </div>

            {items.map((item) => (
              <div
                key={item.id}
                className="grid grid-cols-12 items-center gap-2 rounded-2xl border border-yimory-border bg-yimory-bg/65 p-2.5"
              >
                <div className="col-span-12 sm:col-span-6">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                    placeholder="ชื่อสินค้า เช่น กรอบ12 เดือน"
                    className="input-minimal bg-white py-2.5 text-sm"
                  />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-yimory-muted">
                      x
                    </span>
                    <input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      value={item.qty}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { qty: Math.max(1, Number(e.target.value) || 1) })
                      }
                      aria-label="จำนวน"
                      className="input-minimal bg-white py-2.5 pl-6 pr-2 text-center text-sm tabular-nums"
                    />
                  </div>
                </div>
                <div className="col-span-6 sm:col-span-3">
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-yimory-muted">
                      ฿
                    </span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      value={item.price === 0 ? '' : item.price}
                      onChange={(e) =>
                        handleUpdateItem(item.id, {
                          price: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      placeholder="ราคา"
                      aria-label="ราคาต่อชิ้น (บาท)"
                      className="input-minimal bg-white py-2.5 pl-6 pr-2.5 text-right text-sm font-medium tabular-nums"
                    />
                  </div>
                </div>
                <div className="col-span-2 flex justify-end sm:col-span-1">
                  <button
                    type="button"
                    disabled={items.length <= 1}
                    onClick={() => handleRemoveItem(item.id)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-yimory-muted transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                    aria-label="ลบรายการ"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* ค่าส่ง & ส่วนลด */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs sm:text-sm font-semibold text-yimory-ink">
                ค่าส่ง (บาท)
              </label>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={shippingFee}
                onChange={(e) => {
                  setShippingFee(Math.max(0, Number(e.target.value) || 0));
                  setIsCustomEdited(false);
                }}
                className="input-minimal py-2.5 text-sm font-medium tabular-nums"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[0, 50, 60].map((fee) => (
                  <button
                    key={fee}
                    type="button"
                    onClick={() => {
                      setShippingFee(fee);
                      setIsCustomEdited(false);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition active:scale-95 ${
                      shippingFee === fee
                        ? 'border-yimory-coral bg-yimory-coral-soft text-yimory-coral'
                        : 'border-yimory-border bg-white text-yimory-muted hover:border-yimory-coral/50'
                    }`}
                  >
                    {fee === 0 ? 'ส่งฟรี' : `${fee}.-`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs sm:text-sm font-semibold text-yimory-ink">
                ส่วนลด (บาท)
              </label>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={discount === 0 ? '' : discount}
                onChange={(e) => {
                  setDiscount(Math.max(0, Number(e.target.value) || 0));
                  setIsCustomEdited(false);
                }}
                placeholder="0"
                className="input-minimal py-2.5 text-sm font-medium tabular-nums"
              />
            </div>
          </div>

          {/* ช่องทางชำระ: โอนเงิน | เก็บปลายทาง | Shopee Pay */}
          <div>
            <label className="mb-2 block text-xs sm:text-sm font-semibold text-yimory-ink">
              💰 ช่องทางชำระ
            </label>
            <div className="grid grid-cols-3 gap-2 rounded-2xl bg-yimory-sand/75 p-1.5">
              {PAYMENT_METHOD_OPTIONS.map((opt) => {
                const active = paymentMethod === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setPaymentMethod(opt.value);
                      setIsCustomEdited(false);
                    }}
                    className={`min-h-[44px] rounded-xl px-2 py-2 text-xs sm:text-sm font-semibold transition-all duration-200 active:scale-[0.97] ${
                      active
                        ? 'bg-white text-yimory-ink shadow-sm ring-1 ring-yimory-coral/35'
                        : 'text-yimory-muted hover:text-yimory-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {paymentMethod === 'SHOPEE_PAY' && (
              <p className="mt-1.5 text-xs text-yimory-muted">
                Shopee Pay จะแสดงเฉพาะยอดรวมและหมายเหตุ (ไม่แสดงเลขบัญชีธนาคาร)
              </p>
            )}
          </div>

          {/* COD Fee Input */}
          {paymentMethod === 'COD' && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/75 p-3.5">
              <label className="mb-1.5 block text-xs font-semibold text-amber-950">
                ค่าธรรมเนียมเก็บเงินปลายทาง (บาท)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={codFee}
                  onChange={(e) => {
                    const val = Math.max(0, Number(e.target.value) || 0);
                    setCodFee(val);
                    setSettings((s) => ({ ...s, defaultCodFee: val }));
                    setIsCustomEdited(false);
                  }}
                  className="input-minimal w-28 bg-white py-2 text-sm font-semibold tabular-nums"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[0, 20, 30, 40, 50].map((fee) => (
                    <button
                      key={fee}
                      type="button"
                      onClick={() => {
                        setCodFee(fee);
                        setSettings((s) => ({ ...s, defaultCodFee: fee }));
                        setIsCustomEdited(false);
                      }}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition active:scale-95 ${
                        codFee === fee
                          ? 'border-yimory-coral bg-yimory-coral text-white'
                          : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      {fee === 0 ? 'ฟรี' : `+${fee}.-`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* หมายเหตุ */}
          <div>
            <label className="mb-1.5 block text-xs sm:text-sm font-semibold text-yimory-ink">
              หมายเหตุ
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setIsCustomEdited(false);
              }}
              placeholder="เช่น กรอบรูปครบรอบลูก 12 เดือน สีขาว"
              className="input-minimal py-2.5 text-sm"
            />
          </div>

          {/* Toggle: แนบลิงก์ส่งรูปในบิล */}
          {(linkMode === 'create' || selectedOrderLink) && (
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-yimory-border bg-yimory-bg/70 px-4 py-3 transition hover:border-yimory-coral/50">
              <div>
                <p className="text-xs sm:text-sm font-semibold text-yimory-ink">
                  แนบลิงก์ส่งรูปลูกค้าไว้ท้ายบิล
                </p>
                <p className="text-[11px] text-yimory-muted">
                  ลูกค้ากดส่งรูปต่อจากข้อความสรุปยอดได้เลยในแชทเดียว
                </p>
              </div>
              <input
                type="checkbox"
                checked={includeUploadLink}
                onChange={(e) => {
                  setIncludeUploadLink(e.target.checked);
                  setIsCustomEdited(false);
                }}
                className="h-5 w-5 shrink-0 rounded border-yimory-border accent-yimory-coral"
              />
            </label>
          )}

          {/* Collapsible Bank & Footer Settings */}
          <div className="rounded-2xl border border-yimory-border bg-yimory-bg/60 p-3.5">
            <button
              type="button"
              onClick={() => setShowBankEditor((v) => !v)}
              className="flex w-full items-center justify-between text-xs sm:text-sm font-semibold text-yimory-ink"
            >
              <span className="inline-flex items-center gap-2">
                <Settings2 className="h-4 w-4 text-yimory-coral" />
                ตั้งค่าเลขบัญชีและข้อความท้ายบิล
              </span>
              <span className="inline-flex items-center gap-1 text-yimory-coral">
                {showBankEditor ? (
                  <>
                    ซ่อน <ChevronUp className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    แก้ไข <ChevronDown className="h-4 w-4" />
                  </>
                )}
              </span>
            </button>

            {showBankEditor && (
              <div className="mt-3 space-y-2.5 border-t border-yimory-border/70 pt-3">
                <div>
                  <label className="mb-1 block text-xs text-yimory-muted">ชื่อธนาคาร</label>
                  <input
                    type="text"
                    value={settings.bankName}
                    onChange={(e) => {
                      setSettings((s) => ({ ...s, bankName: e.target.value }));
                      setIsCustomEdited(false);
                    }}
                    className="input-minimal bg-white py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-yimory-muted">เลขที่บัญชี</label>
                    <input
                      type="text"
                      value={settings.accountNumber}
                      onChange={(e) => {
                        setSettings((s) => ({ ...s, accountNumber: e.target.value }));
                        setIsCustomEdited(false);
                      }}
                      className="input-minimal bg-white py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-yimory-muted">ชื่อบัญชี</label>
                    <input
                      type="text"
                      value={settings.accountName}
                      onChange={(e) => {
                        setSettings((s) => ({ ...s, accountName: e.target.value }));
                        setIsCustomEdited(false);
                      }}
                      className="input-minimal bg-white py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-yimory-muted">
                    ข้อความปิดท้าย (โอนเงิน)
                  </label>
                  <input
                    type="text"
                    value={settings.footerNote}
                    onChange={(e) => {
                      setSettings((s) => ({ ...s, footerNote: e.target.value }));
                      setIsCustomEdited(false);
                    }}
                    className="input-minimal bg-white py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-yimory-muted">
                    ข้อความปิดท้าย (เก็บเงินปลายทาง COD)
                  </label>
                  <input
                    type="text"
                    value={settings.codFooterNote}
                    onChange={(e) => {
                      setSettings((s) => ({ ...s, codFooterNote: e.target.value }));
                      setIsCustomEdited(false);
                    }}
                    className="input-minimal bg-white py-2 text-sm"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: ตัวอย่างบิลขาย (Dark High-Contrast Card matching screenshot) */}
        <div className="card-minimal space-y-4 p-4 sm:p-5 lg:sticky lg:top-20 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-yimory-ink" />
              <h3 className="text-base font-semibold text-yimory-ink">ตัวอย่างบิลขาย</h3>
            </div>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs sm:text-sm font-bold text-emerald-700 tabular-nums">
              รวม ฿{formatBaht(totals.grandTotal)}
            </span>
          </div>

          {/* Dark Bill Preview Box */}
          <div className="relative overflow-hidden rounded-2xl bg-[#141C2B] p-4 sm:p-5 text-[#F1F5F9] shadow-inner">
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2 text-[11px] text-slate-400">
              <span>{getPaymentMethodLabel(paymentMethod)}</span>
              <div className="flex items-center gap-2">
                {isCustomEdited && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomEdited(false);
                      setIsEditingMessage(false);
                    }}
                    className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    รีเซ็ต
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!isEditingMessage && !isCustomEdited) {
                      setCustomMessage(generatedMessage);
                    }
                    setIsEditingMessage((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-slate-200 transition hover:bg-white/20"
                >
                  <PencilLine className="h-3 w-3" />
                  {isEditingMessage ? 'ดูตัวอย่าง' : 'แก้ข้อความ'}
                </button>
              </div>
            </div>

            {isEditingMessage ? (
              <textarea
                rows={13}
                value={finalMessage}
                onChange={(e) => {
                  setCustomMessage(e.target.value);
                  setIsCustomEdited(true);
                }}
                className="w-full resize-none rounded-xl border border-white/15 bg-white/5 p-3 font-sans text-sm leading-relaxed text-slate-100 focus:border-yimory-coral focus:outline-none"
              />
            ) : (
              <pre className="min-h-[240px] whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-100">
                {finalMessage}
              </pre>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          {saveBanner && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs sm:text-sm text-emerald-900">
              <div className="flex items-start gap-2 font-medium">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>{saveBanner.message}</span>
              </div>
              {saveBanner.uploadUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    await copyTextSafe(saveBanner.uploadUrl!);
                    setCopiedUploadUrl(true);
                    setTimeout(() => setCopiedUploadUrl(false), 2000);
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                >
                  {copiedUploadUrl ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      คัดลอกลิงก์แล้ว
                    </>
                  ) : (
                    <>
                      <Link2 className="h-3.5 w-3.5" />
                      คัดลอกเฉพาะลิงก์ส่งรูป
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Action Buttons matching screenshot hierarchy */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAndCopy()}
              className="btn-primary min-h-[48px] w-full rounded-2xl py-3.5 text-sm sm:text-base font-semibold"
            >
              {saving ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  กำลังบันทึก...
                </>
              ) : linkMode === 'create' ? (
                <>
                  <Sparkles className="h-5 w-5" />
                  {primaryButtonLabel}
                </>
              ) : selectedOrder ? (
                <>
                  <Save className="h-5 w-5" />
                  {primaryButtonLabel}
                </>
              ) : (
                <>
                  <Copy className="h-5 w-5" />
                  {primaryButtonLabel}
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyOnly()}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[#141C2B] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1E293B] active:scale-[0.97]"
              >
                {copiedOnly ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-400" />
                    คัดลอกแล้ว!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    คัดลอกอย่างเดียว
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleResetForm}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-yimory-border bg-white px-4 py-3 text-sm font-semibold text-yimory-ink transition hover:bg-yimory-sand/70 active:scale-[0.97]"
              >
                <RotateCcw className="h-4 w-4" />
                ล้างข้อมูล
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Billed Orders (Quick Recall) */}
      {recentBilledOrders.length > 0 && (
        <div className="card-minimal p-4 sm:p-5">
          <h3 className="mb-3 text-sm font-semibold text-yimory-ink">
            ออเดอร์ที่บันทึกบิลล่าสุด (แตะเพื่อเรียกดู / แก้ไข)
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {recentBilledOrders.map(({ order, bill }) => (
              <button
                key={order.id}
                type="button"
                onClick={() => loadOrderIntoForm(order)}
                className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.98] ${
                  selectedOrderCode === order.order_code
                    ? 'border-yimory-coral bg-yimory-coral-soft/55'
                    : 'border-yimory-border bg-yimory-bg/50 hover:border-yimory-coral/50 hover:bg-white'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-semibold text-yimory-ink">
                    {order.order_code}
                  </p>
                  <p className="truncate text-sm font-medium text-yimory-brown">
                    {order.customer_name || order.products?.name || '-'}
                  </p>
                  <p className="truncate text-[11px] text-yimory-muted">
                    {getPaymentMethodLabel(bill.paymentMethod)}
                    {bill.note ? ` • ${bill.note}` : ''}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700 tabular-nums">
                  ฿{formatBaht(bill.grandTotal)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
