import { Check, Copy, Plus, Receipt, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Product } from '../types/domain';

interface AdminBillSummaryModalProps {
  products: Product[];
  onClose: () => void;
}

interface BillItem {
  id: number;
  name: string;
  qty: number;
  price: number;
}

interface BillSettings {
  bankName: string;
  accountNumber: string;
  accountName: string;
  footerNote: string;
  codFooterNote: string;
  defaultShipping: number;
  defaultCodFee: number;
}

const STORAGE_KEY = 'yimory_admin_bill_settings_v1';

const DEFAULT_SETTINGS: BillSettings = {
  bankName: 'ธนาคารคลิกซ์ (CLICK)',
  accountNumber: '1664646659',
  accountName: 'นายฤทธิกุล จ๋อมแก้ว',
  footerNote: 'โอนแล้วแจ้งสลิป + ชื่อที่อยู่เบอร์โทรได้เลยครับ 🙏',
  codFooterNote: 'แจ้งชื่อ ที่อยู่ เบอร์โทรสำหรับจัดส่งได้เลยครับ 🙏',
  defaultShipping: 50,
  defaultCodFee: 30,
};

function loadBillSettings(): BillSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<BillSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function formatBaht(num: number): string {
  return num.toLocaleString('th-TH');
}

export function AdminBillSummaryModal({ products, onClose }: AdminBillSummaryModalProps) {
  const [settings, setSettings] = useState<BillSettings>(() => loadBillSettings());
  const [items, setItems] = useState<BillItem[]>([
    { id: 1, name: 'กรอบ 12 เดือน', qty: 1, price: 450 },
  ]);
  const [shippingFee, setShippingFee] = useState<number>(() => loadBillSettings().defaultShipping);
  const [discount, setDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'TRANSFER' | 'COD'>('TRANSFER');
  const [codFee, setCodFee] = useState<number>(() => loadBillSettings().defaultCodFee);

  // ให้แอดมินแก้ข้อความสรุปก่อนก๊อปได้อิสระ
  const [customMessage, setCustomMessage] = useState<string>('');
  const [isCustomEdited, setIsCustomEdited] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [showBankEditor, setShowBankEditor] = useState<boolean>(false);

  // บันทึกข้อมูลบัญชีและข้อความท้ายบิลอัตโนมัติลง localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + Math.max(0, item.qty) * Math.max(0, item.price), 0),
    [items],
  );
  const effectiveCodFee = paymentMethod === 'COD' ? Math.max(0, codFee) : 0;
  const grandTotal = Math.max(
    0,
    subtotal + Math.max(0, shippingFee) + effectiveCodFee - Math.max(0, discount),
  );

  const generatedMessage = useMemo(() => {
    const itemLines = items
      .filter((i) => i.name.trim())
      .map((i) => {
        const lineTotal = Math.max(0, i.qty) * Math.max(0, i.price);
        if (i.qty > 1) {
          return `${i.name.trim()} x${i.qty} ราคา ${formatBaht(lineTotal)} .-`;
        }
        return `${i.name.trim()} ราคา ${formatBaht(lineTotal)} .-`;
      });

    const lines: string[] = ['สรุปยอดรายการสินค้า', ...itemLines, ''];

    if (shippingFee > 0) {
      lines.push(`ค่าส่ง : ${formatBaht(shippingFee)} .-`);
    } else {
      lines.push('ค่าส่ง : ส่งฟรี 🎉');
    }

    if (paymentMethod === 'COD' && effectiveCodFee > 0) {
      lines.push(`ค่าธรรมเนียมปลายทาง (COD) : ${formatBaht(effectiveCodFee)} .-`);
    }

    if (discount > 0) {
      lines.push(`ส่วนลด : -${formatBaht(discount)} .-`);
    }

    lines.push(
      '',
      `👉 ยอดรวมสุทธิ ${formatBaht(grandTotal)} บาท`,
      '',
      '-----------------------------------',
    );

    if (paymentMethod === 'COD') {
      lines.push(
        '🚚 รูปแบบการชำระเงิน : เก็บเงินปลายทาง (COD)',
        `ยอดชำระหน้าบ้าน : ${formatBaht(grandTotal)} บาท`,
        '',
        settings.codFooterNote,
      );
    } else {
      lines.push(
        'ชำระเงินได้ที่',
        `💳 ${settings.bankName}`,
        `เลขที่ : ${settings.accountNumber}`,
        `ชื่อบัญชี : ${settings.accountName}`,
        '',
        settings.footerNote,
      );
    }

    return lines.join('\n');
  }, [items, shippingFee, paymentMethod, effectiveCodFee, discount, grandTotal, settings]);

  const finalMessage = isCustomEdited ? customMessage : generatedMessage;

  const handleAddItem = (presetName = '', presetPrice = 450) => {
    setItems((prev) => [
      ...prev,
      { id: Date.now() + Math.random(), name: presetName, qty: 1, price: presetPrice },
    ]);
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

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(finalMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('คัดลอกข้อความสรุปยอดส่งลูกค้า:', finalMessage);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/45 p-3 backdrop-blur-[2px] sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-yimory-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Receipt className="h-5 w-5 text-yimory-coral" />
            <div>
              <h2 className="text-lg font-semibold text-yimory-ink">
                สรุปยอดโอนส่งลูกค้า
              </h2>
              <p className="text-xs sm:text-sm text-yimory-muted">
                คำนวณยอดอัตโนมัติ แก้ข้อความและเลขบัญชีได้ กดคัดลอกวางในแชททันที
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-yimory-muted hover:bg-yimory-sand"
            aria-label="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
          {/* Left: Items & Calculation */}
          <div className="space-y-4 lg:col-span-7">
            {/* Quick Add Product Chips */}
            {products.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-yimory-muted">
                  เพิ่มรายการสินค้าด่วน:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {products.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleAddItem(p.name, 450)}
                      className="rounded-full border border-yimory-border bg-yimory-bg px-3 py-1 text-xs font-medium text-yimory-ink transition hover:border-yimory-coral hover:bg-yimory-coral-soft active:scale-95"
                    >
                      + {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Item Rows */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-yimory-ink">รายการสินค้า</span>
                <button
                  type="button"
                  onClick={() => handleAddItem('', 450)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-yimory-coral hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มรายการ
                </button>
              </div>

              {items.map((item) => (
                <div
                  key={item.id}
                  className="grid grid-cols-12 items-center gap-2 rounded-2xl border border-yimory-border bg-yimory-bg/60 p-2.5"
                >
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                    placeholder="ชื่อสินค้า เช่น กรอบ 12 เดือน"
                    className="input-minimal col-span-12 bg-white py-2 text-sm sm:col-span-6"
                  />
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      value={item.qty}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { qty: Math.max(1, Number(e.target.value) || 1) })
                      }
                      title="จำนวน"
                      className="input-minimal bg-white px-2 py-2 text-center text-sm"
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-3">
                    <input
                      type="number"
                      min={0}
                      value={item.price}
                      onChange={(e) =>
                        handleUpdateItem(item.id, {
                          price: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      placeholder="ราคา"
                      title="ราคาต่อชิ้น (บาท)"
                      className="input-minimal bg-white px-2.5 py-2 text-right text-sm"
                    />
                  </div>
                  <div className="col-span-2 flex justify-end sm:col-span-1">
                    <button
                      type="button"
                      disabled={items.length <= 1}
                      onClick={() => handleRemoveItem(item.id)}
                      className="rounded-lg p-1.5 text-yimory-muted hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                      aria-label="ลบรายการ"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Shipping & Discount */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-yimory-ink">
                  ค่าส่ง (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  value={shippingFee}
                  onChange={(e) => {
                    setShippingFee(Math.max(0, Number(e.target.value) || 0));
                    setIsCustomEdited(false);
                  }}
                  className="input-minimal py-2 text-sm"
                />
                <div className="mt-1.5 flex gap-1.5">
                  {[0, 50, 60].map((fee) => (
                    <button
                      key={fee}
                      type="button"
                      onClick={() => {
                        setShippingFee(fee);
                        setIsCustomEdited(false);
                      }}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                        shippingFee === fee
                          ? 'border-yimory-coral bg-yimory-coral-soft text-yimory-coral'
                          : 'border-yimory-border bg-white text-yimory-muted'
                      }`}
                    >
                      {fee === 0 ? 'ส่งฟรี' : `${fee}.-`}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-yimory-ink">
                  ส่วนลด (บาท)
                </label>
                <input
                  type="number"
                  min={0}
                  value={discount}
                  onChange={(e) => {
                    setDiscount(Math.max(0, Number(e.target.value) || 0));
                    setIsCustomEdited(false);
                  }}
                  className="input-minimal py-2 text-sm"
                />
              </div>
            </div>

            {/* Payment Method Toggle: โอนชำระ / เก็บเงินปลายทาง (COD) */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-yimory-ink">
                รูปแบบการชำระเงิน
              </label>
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-yimory-sand/70 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('TRANSFER');
                    setIsCustomEdited(false);
                  }}
                  className={`rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition ${
                    paymentMethod === 'TRANSFER'
                      ? 'bg-white text-yimory-brown shadow-sm'
                      : 'text-yimory-muted hover:text-yimory-ink'
                  }`}
                >
                  💳 โอนชำระ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('COD');
                    setIsCustomEdited(false);
                  }}
                  className={`rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition ${
                    paymentMethod === 'COD'
                      ? 'bg-white text-yimory-brown shadow-sm'
                      : 'text-yimory-muted hover:text-yimory-ink'
                  }`}
                >
                  🚚 เก็บเงินปลายทาง (COD)
                </button>
              </div>
            </div>

            {/* COD Fee Input (แสดงเมื่อเลือกเก็บเงินปลายทาง) */}
            {paymentMethod === 'COD' && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                <label className="mb-1.5 block text-xs font-semibold text-amber-950">
                  ค่าธรรมเนียมเก็บเงินปลายทาง (บาท)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    value={codFee}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      setCodFee(val);
                      setSettings((s) => ({ ...s, defaultCodFee: val }));
                      setIsCustomEdited(false);
                    }}
                    className="input-minimal w-28 bg-white py-2 text-sm font-semibold"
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
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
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

            {/* Grand Total Bar */}
            <div className="flex items-center justify-between rounded-2xl border border-yimory-coral/35 bg-yimory-coral-soft/50 px-4 py-3">
              <span className="text-sm font-semibold text-yimory-brown">ยอดรวมสุทธิ</span>
              <span className="text-xl font-bold text-yimory-coral">
                {formatBaht(grandTotal)} บาท
              </span>
            </div>

            {/* Collapsible Bank & Footer Settings */}
            <div className="rounded-2xl border border-yimory-border bg-yimory-bg/60 p-3.5">
              <button
                type="button"
                onClick={() => setShowBankEditor((v) => !v)}
                className="flex w-full items-center justify-between text-xs sm:text-sm font-semibold text-yimory-ink"
              >
                <span>💳 ตั้งค่าเลขบัญชีและข้อความท้ายบิล</span>
                <span className="text-yimory-coral">
                  {showBankEditor ? 'ซ่อน' : 'แก้ไข'}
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
                    <label className="mb-1 block text-xs text-yimory-muted">ข้อความปิดท้าย (โอนชำระ)</label>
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
                    <label className="mb-1 block text-xs text-yimory-muted">ข้อความปิดท้าย (เก็บเงินปลายทาง COD)</label>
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

          {/* Right: Live Editable Message Preview */}
          <div className="flex flex-col justify-between gap-3 lg:col-span-5">
            <div className="flex flex-1 flex-col">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-sm font-semibold text-yimory-ink">
                  ตัวอย่างข้อความ (พิมพ์แก้ได้โดยตรง)
                </label>
                {isCustomEdited && (
                  <button
                    type="button"
                    onClick={() => setIsCustomEdited(false)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-yimory-muted hover:text-yimory-coral"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    รีเซ็ต
                  </button>
                )}
              </div>
              <textarea
                rows={13}
                value={finalMessage}
                onChange={(e) => {
                  setCustomMessage(e.target.value);
                  setIsCustomEdited(true);
                }}
                className="input-minimal flex-1 resize-none bg-yimory-bg/70 font-sans text-sm leading-relaxed"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="btn-primary w-full py-3.5 text-base"
            >
              {copied ? (
                <>
                  <Check className="h-5 w-5" />
                  คัดลอกสรุปยอดแล้ว! วางส่งแชทได้เลย
                </>
              ) : (
                <>
                  <Copy className="h-5 w-5" />
                  คัดลอกข้อความสรุปยอด
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
