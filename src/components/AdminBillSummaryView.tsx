import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileText,
  PencilLine,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildBillMessage,
  calculateBillTotals,
  formatBaht,
  getPaymentMethodLabel,
  loadBillHistory,
  loadBillSettings,
  PAYMENT_METHOD_OPTIONS,
  saveBillHistory,
  saveBillSettings,
  type BillHistoryEntry,
  type BillItem,
  type BillPaymentMethod,
  type BillSettings,
} from '../lib/bill';
import type { OrderEconomicsInput } from '../lib/economics';
import { isUnlimitedPairProduct, resolveProductBasePrice } from '../lib/pairPricing';
import { sanitizePromptPayDigits } from '../lib/promptpay';
import type { Product } from '../types/domain';
import { PromptPayQrCard } from './PromptPayQrCard';

interface AdminBillSummaryViewProps {
  products: Product[];
  onCreateOrderFromBill?: (prefill: {
    note: string;
    productName?: string;
    items?: BillItem[];
    economics?: OrderEconomicsInput;
  }) => void;
  onOpenProductManager?: () => void;
}

function parseNumericInput(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return 0;
  return parseInt(digits, 10) || 0;
}

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('th-TH', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AdminBillSummaryView({
  products,
  onCreateOrderFromBill,
  onOpenProductManager,
}: AdminBillSummaryViewProps) {
  const [settings, setSettings] = useState<BillSettings>(() => loadBillSettings());
  const [history, setHistory] = useState<BillHistoryEntry[]>(() => loadBillHistory());

  // Bill fields (standalone — ไม่ผูก/ไม่สร้างออเดอร์จนกว่าลูกค้าจะโอนจริง)
  const [items, setItems] = useState<BillItem[]>([
    { id: 1, name: 'กรอบ 12 เดือน', qty: 1, price: 450 },
  ]);
  const [shippingFee, setShippingFee] = useState<number>(() => loadBillSettings().defaultShipping);
  const [discount, setDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<BillPaymentMethod>('TRANSFER');
  const [codFee, setCodFee] = useState<number>(() => loadBillSettings().defaultCodFee);
  const [note, setNote] = useState<string>('');

  // Preview & editing
  const [customMessage, setCustomMessage] = useState<string>('');
  const [isCustomEdited, setIsCustomEdited] = useState<boolean>(false);
  const [isEditingMessage, setIsEditingMessage] = useState<boolean>(false);
  const [showBankEditor, setShowBankEditor] = useState<boolean>(false);

  // Action feedback
  const [copiedOnly, setCopiedOnly] = useState<boolean>(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [copiedHistoryId, setCopiedHistoryId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    saveBillSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveBillHistory(history);
  }, [history]);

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
      }),
    [items, shippingFee, discount, paymentMethod, codFee, note, settings],
  );

  const finalMessage = isCustomEdited ? customMessage : generatedMessage;

  const pendingCount = useMemo(
    () => history.filter((h) => h.status === 'PENDING').length,
    [history],
  );

  const handleAddItem = (presetName = '', presetPrice = 450) => {
    setItems((prev) => {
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
    setIsCustomEdited(false);
    setIsEditingMessage(false);
    setCustomMessage('');
    setSavedFeedback(null);
    setErrorMsg(null);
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
    const validItems = items.filter((i) => i.name.trim());
    if (validItems.length === 0) {
      setErrorMsg('กรุณาระบุชื่อสินค้าอย่างน้อย 1 รายการ');
      return;
    }

    const entry: BillHistoryEntry = {
      id: `bill_${Date.now()}`,
      items: validItems.map((i) => ({ ...i, qty: Math.max(1, i.qty) })),
      shippingFee: Math.max(0, shippingFee),
      discount: Math.max(0, discount),
      paymentMethod,
      codFee: Math.max(0, codFee),
      note: note.trim(),
      grandTotal: totals.grandTotal,
      message: finalMessage,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
    };

    setHistory((prev) => [entry, ...prev].slice(0, 50));
    await copyTextSafe(finalMessage);
    setSavedFeedback('บันทึกประวัติบิลและคัดลอกเรียบร้อย! วางส่งลูกค้าในแชทได้เลย');
    setTimeout(() => setSavedFeedback(null), 3500);
  };

  const handleLoadFromHistory = (entry: BillHistoryEntry) => {
    setItems(entry.items.map((it, idx) => ({ ...it, id: Date.now() + idx })));
    setShippingFee(entry.shippingFee);
    setDiscount(entry.discount);
    setPaymentMethod(entry.paymentMethod);
    setCodFee(entry.codFee);
    setNote(entry.note);
    setIsCustomEdited(false);
    setIsEditingMessage(false);
    setErrorMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleHistoryStatus = (id: string) => {
    setHistory((prev) =>
      prev.map((h) =>
        h.id === id ? { ...h, status: h.status === 'PAID' ? 'PENDING' : 'PAID' } : h,
      ),
    );
  };

  const handleDeleteHistory = (id: string) => {
    setHistory((prev) => prev.filter((h) => h.id !== id));
  };

  const handleCopyHistoryMessage = async (entry: BillHistoryEntry) => {
    await copyTextSafe(entry.message);
    setCopiedHistoryId(entry.id);
    setTimeout(() => setCopiedHistoryId((cur) => (cur === entry.id ? null : cur)), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Main 2-Column Workspace: Left Form + Right Live Dark Preview */}
      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        {/* Left: สร้างบิลขาย Form */}
        <div className="card-minimal space-y-5 p-4 sm:p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-yimory-border/80 pb-3.5">
            <div className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-yimory-coral" />
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-yimory-ink">
                  สร้างบิลขาย / สรุปยอด
                </h2>
                <p className="text-xs text-yimory-muted">
                  สร้างแยกจากคิวออเดอร์ ส่งยอดให้ลูกค้าก่อน ค่อยเปิดออเดอร์เมื่อโอนจริง
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetForm}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium text-yimory-muted transition hover:bg-yimory-sand hover:text-yimory-ink active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ล้างฟอร์ม
            </button>
          </div>

          {/* Quick Add Product Chips (pulling live prices from Admin Product Manager) */}
          {products.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-yimory-muted">
                  แตะเพิ่มสินค้าด่วน:
                </p>
                {onOpenProductManager && (
                  <button
                    type="button"
                    onClick={onOpenProductManager}
                    className="text-xs font-semibold text-yimory-coral hover:underline"
                  >
                    + เพิ่มสินค้า / แก้ราคา
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {products.map((p) => {
                  const is4x6 = isUnlimitedPairProduct(p);
                  const basePrice = resolveProductBasePrice(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        handleAddItem(
                          is4x6 ? `${p.name} (1 คู่ / 2 กรอบ)` : p.name,
                          basePrice,
                        )
                      }
                      className="rounded-full border border-yimory-border bg-yimory-bg px-3 py-1.5 text-xs font-medium text-yimory-ink transition hover:border-yimory-coral hover:bg-yimory-coral-soft active:scale-95"
                    >
                      + {p.name}{' '}
                      <span className="font-semibold text-yimory-coral tabular-nums">
                        ({formatBaht(basePrice)}.-)
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* รายการสินค้า — กล่องไฮไลต์เด่นชัด มองเห็นทันทีไม่ต้องกวาดสายตา */}
          <div className="space-y-3 rounded-2xl border-2 border-yimory-coral/45 bg-gradient-to-br from-[#FFF6F1] via-white to-[#FDF2EC] p-3.5 sm:p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-yimory-coral/20 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-yimory-coral text-xs font-bold text-white shadow-sm">
                  {items.length}
                </span>
                <span className="text-sm sm:text-base font-bold text-yimory-ink">
                  รายการสินค้าในบิล
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-yimory-coral ring-1 ring-yimory-coral/25 tabular-nums">
                  รวม ฿{formatBaht(totals.subtotal)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleAddItem('', 450)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-yimory-coral px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-yimory-coral-hover active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มรายการ
              </button>
            </div>

            {items.map((item, idx) => (
              <div
                key={item.id}
                className="grid grid-cols-12 items-center gap-2 rounded-2xl border border-yimory-coral/25 bg-white p-3 shadow-xs"
              >
                <div className="col-span-12 sm:col-span-6">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-yimory-coral-soft text-[11px] font-bold text-yimory-coral">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                      placeholder="ชื่อสินค้า เช่น กรอบ12 เดือน"
                      className="input-minimal bg-yimory-bg/50 py-2.5 text-sm font-semibold text-yimory-ink focus:bg-white"
                    />
                  </div>
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-yimory-muted">
                      x
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={item.qty === 0 ? '' : String(item.qty)}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { qty: parseNumericInput(e.target.value) })
                      }
                      onBlur={() => {
                        if (item.qty < 1) handleUpdateItem(item.id, { qty: 1 });
                      }}
                      placeholder="1"
                      aria-label="จำนวน"
                      className="input-minimal bg-yimory-bg/50 py-2.5 pl-6 pr-2 text-center text-sm font-bold text-yimory-ink tabular-nums focus:bg-white"
                    />
                  </div>
                </div>
                <div className="col-span-6 sm:col-span-3">
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-yimory-coral">
                      ฿
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={item.price === 0 ? '' : String(item.price)}
                      onChange={(e) =>
                        handleUpdateItem(item.id, {
                          price: parseNumericInput(e.target.value),
                        })
                      }
                      placeholder="0"
                      aria-label="ราคาต่อชิ้น (บาท)"
                      className="input-minimal border-yimory-coral/35 bg-[#FFF9F6] py-2.5 pl-6 pr-2.5 text-right text-sm font-bold text-yimory-coral tabular-nums focus:bg-white"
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
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={shippingFee === 0 ? '' : String(shippingFee)}
                onChange={(e) => {
                  setShippingFee(parseNumericInput(e.target.value));
                  setIsCustomEdited(false);
                }}
                placeholder="0"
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
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={discount === 0 ? '' : String(discount)}
                onChange={(e) => {
                  setDiscount(parseNumericInput(e.target.value));
                  setIsCustomEdited(false);
                }}
                placeholder="0"
                className="input-minimal py-2.5 text-sm font-medium tabular-nums"
              />
            </div>
          </div>

          {/* ช่องทางชำระ: โอนเงิน | เก็บปลายทาง */}
          <div>
            <label className="mb-2 block text-xs sm:text-sm font-semibold text-yimory-ink">
              💰 ช่องทางชำระ
            </label>
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-yimory-sand/75 p-1.5">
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
                    className={`min-h-[44px] rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition-all duration-200 active:scale-[0.97] ${
                      active
                        ? 'bg-white text-yimory-ink shadow-sm ring-1 ring-yimory-coral/35'
                        : 'text-yimory-muted hover:text-yimory-ink'
                    }`}
                  >
                    {opt.value === 'TRANSFER' ? '💳 โอนเงิน' : '🚚 เก็บปลายทาง'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* COD Fee Input */}
          {paymentMethod === 'COD' && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/75 p-3.5">
              <label className="mb-1.5 block text-xs font-semibold text-amber-950">
                ค่าธรรมเนียมเก็บเงินปลายทาง (บาท)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={codFee === 0 ? '' : String(codFee)}
                  onChange={(e) => {
                    const val = parseNumericInput(e.target.value);
                    setCodFee(val);
                    setSettings((s) => ({ ...s, defaultCodFee: val }));
                    setIsCustomEdited(false);
                  }}
                  placeholder="0"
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
                    เบอร์พร้อมเพย์ / เลขบัตรฯ (สำหรับสร้าง QR ล็อกยอด)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={settings.promptPayId}
                    onChange={(e) => {
                      setSettings((s) => ({
                        ...s,
                        promptPayId: sanitizePromptPayDigits(e.target.value).slice(0, 15),
                      }));
                    }}
                    placeholder="เบอร์มือถือ 10 หลัก หรือเลขบัตรฯ 13 หลัก"
                    className="input-minimal bg-white py-2 font-mono text-sm"
                  />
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

        {/* Right: ตัวอย่างบิลขาย (Dark High-Contrast Card) */}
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

          {savedFeedback && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-emerald-900">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{savedFeedback}</span>
            </div>
          )}

          {/* Action Buttons matching screenshot hierarchy */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleSaveAndCopy()}
              className="btn-primary min-h-[48px] w-full rounded-2xl py-3.5 text-sm sm:text-base font-semibold"
            >
              <Save className="h-5 w-5" />
              บันทึกประวัติ + คัดลอกบิลขาย
            </button>

            {onCreateOrderFromBill && (
              <button
                type="button"
                onClick={() => {
                  const validBillItems = items
                    .filter((i) => i.name.trim())
                    .map((i) => ({ ...i, qty: Math.max(1, i.qty || 1) }));
                  onCreateOrderFromBill({
                    note: note.trim(),
                    productName: validBillItems[0]?.name,
                    items: validBillItems,
                    economics: {
                      subtotal: totals.subtotal,
                      shippingFee: Math.max(0, shippingFee),
                      discount: Math.max(0, discount),
                      codFee: paymentMethod === 'COD' ? Math.max(0, codFee) : 0,
                      grandTotal: totals.grandTotal,
                      paymentMethod: paymentMethod === 'COD' ? 'COD' : 'TRANSFER',
                    },
                  });
                }}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-yimory-coral/40 bg-yimory-coral-soft/60 px-4 py-2.5 text-sm font-bold text-yimory-coral transition hover:bg-yimory-coral hover:text-white active:scale-[0.98]"
              >
                <Plus className="h-4 w-4" />
                เปิดออเดอร์จากบิลนี้ ({items.reduce((sum, i) => sum + Math.max(1, i.qty || 1), 0)} ชิ้น)
              </button>
            )}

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

          {/* PromptPay Locked-Amount QR Card (แสดงเมื่อเลือกโอนเงิน) */}
          {paymentMethod === 'TRANSFER' && (
            <PromptPayQrCard
              promptPayId={settings.promptPayId}
              accountName={settings.accountName}
              amount={totals.grandTotal}
              onChangePromptPayId={(nextId) =>
                setSettings((s) => ({ ...s, promptPayId: nextId }))
              }
            />
          )}
        </div>
      </div>

      {/* Standalone Bill History (separate from Orders queue — convert to Order only when paid!) */}
      {history.length > 0 && (
        <div className="card-minimal p-4 sm:p-5">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-yimory-coral" />
              <h3 className="text-sm sm:text-base font-semibold text-yimory-ink">
                ประวัติบิลที่ส่งล่าสุด
              </h3>
              {pendingCount > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  รอโอน {pendingCount} รายการ
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('ล้างประวัติบิลทั้งหมดบนอุปกรณ์นี้?')) {
                  setHistory([]);
                }
              }}
              className="text-xs font-medium text-yimory-muted hover:text-rose-600"
            >
              ล้างประวัติทั้งหมด
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {history.map((entry) => {
              const title = entry.items.map((i) => (i.qty > 1 ? `${i.name} x${i.qty}` : i.name)).join(', ');
              const isPaid = entry.status === 'PAID';
              const isCopied = copiedHistoryId === entry.id;

              return (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-yimory-border bg-yimory-bg/55 p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-yimory-ink">{title}</p>
                      {entry.note && (
                        <p className="mt-0.5 truncate text-xs text-yimory-brown">
                          หมายเหตุ: {entry.note}
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-yimory-muted">
                        {formatShortTime(entry.createdAt)} • {getPaymentMethodLabel(entry.paymentMethod)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700 tabular-nums">
                        ฿{formatBaht(entry.grandTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleToggleHistoryStatus(entry.id)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                          isPaid
                            ? 'bg-emerald-600 text-white'
                            : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                        }`}
                      >
                        {isPaid ? '✓ โอนแล้ว' : 'รอโอน'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-yimory-border/70 pt-2.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyHistoryMessage(entry)}
                      className="inline-flex items-center gap-1 rounded-full border border-yimory-border bg-white px-3 py-1.5 text-xs font-medium text-yimory-ink transition hover:border-yimory-coral hover:text-yimory-coral"
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      {isCopied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLoadFromHistory(entry)}
                      className="inline-flex items-center gap-1 rounded-full border border-yimory-border bg-white px-3 py-1.5 text-xs font-medium text-yimory-ink transition hover:bg-yimory-sand/70"
                    >
                      โหลดแก้
                    </button>
                    {onCreateOrderFromBill && (
                      <button
                        type="button"
                        onClick={() => {
                          const entrySubtotal = entry.items.reduce(
                            (s, it) => s + Math.max(1, it.qty || 1) * Math.max(0, it.price || 0),
                            0,
                          );
                          onCreateOrderFromBill({
                            note: entry.note,
                            productName: entry.items[0]?.name,
                            items: entry.items,
                            economics: {
                              subtotal: entrySubtotal,
                              shippingFee: Math.max(0, entry.shippingFee || 0),
                              discount: Math.max(0, entry.discount || 0),
                              codFee: entry.paymentMethod === 'COD' ? Math.max(0, entry.codFee || 0) : 0,
                              grandTotal: Math.max(0, entry.grandTotal || 0),
                              paymentMethod: entry.paymentMethod === 'COD' ? 'COD' : 'TRANSFER',
                            },
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-yimory-coral-soft px-3 py-1.5 text-xs font-semibold text-yimory-coral transition hover:bg-yimory-coral hover:text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        เปิดออเดอร์ ({entry.items.reduce((sum, i) => sum + Math.max(1, i.qty || 1), 0)} ชิ้น)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteHistory(entry.id)}
                      className="ml-auto rounded-lg p-1.5 text-yimory-muted hover:bg-rose-50 hover:text-rose-600"
                      aria-label="ลบบิลนี้"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
