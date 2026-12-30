export type BillPaymentMethod = 'TRANSFER' | 'COD';

export type BillHistoryStatus = 'PENDING' | 'PAID';

export interface BillItem {
  id: number;
  name: string;
  qty: number;
  price: number;
}

export interface BillSettings {
  bankName: string;
  accountNumber: string;
  accountName: string;
  promptPayId: string;
  footerNote: string;
  codFooterNote: string;
  defaultShipping: number;
  defaultCodFee: number;
}

export interface BillHistoryEntry {
  id: string;
  items: BillItem[];
  shippingFee: number;
  discount: number;
  paymentMethod: BillPaymentMethod;
  codFee: number;
  note: string;
  grandTotal: number;
  message: string;
  status: BillHistoryStatus;
  createdAt: string;
}

export const BILL_SETTINGS_STORAGE_KEY = 'yimory_admin_bill_settings_v1';
export const BILL_HISTORY_STORAGE_KEY = 'yimory_admin_bill_history_v1';

export const DEFAULT_BILL_SETTINGS: BillSettings = {
  bankName: 'ธนาคารคลิกซ์ (CLICK)',
  accountNumber: '1664646659',
  accountName: 'นายฤทธิกุล จ๋อมแก้ว',
  promptPayId: '0963646949',
  footerNote: 'โอนแล้วแจ้งสลิป + ชื่อที่อยู่เบอร์โทรได้เลยครับ 🙏',
  codFooterNote: 'แจ้งชื่อ ที่อยู่ เบอร์โทรสำหรับจัดส่งได้เลยครับ 🙏',
  defaultShipping: 50,
  defaultCodFee: 30,
};

export const PAYMENT_METHOD_OPTIONS: {
  value: BillPaymentMethod;
  label: string;
}[] = [
  { value: 'TRANSFER', label: 'โอนเงิน' },
  { value: 'COD', label: 'เก็บปลายทาง' },
];

export function getPaymentMethodLabel(method: BillPaymentMethod): string {
  return PAYMENT_METHOD_OPTIONS.find((opt) => opt.value === method)?.label ?? 'โอนเงิน';
}

export function loadBillSettings(): BillSettings {
  try {
    const raw = window.localStorage.getItem(BILL_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_BILL_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BillSettings>;
    return {
      ...DEFAULT_BILL_SETTINGS,
      ...parsed,
      promptPayId: parsed.promptPayId?.trim() || DEFAULT_BILL_SETTINGS.promptPayId,
    };
  } catch {
    return DEFAULT_BILL_SETTINGS;
  }
}

export function saveBillSettings(settings: BillSettings): void {
  try {
    window.localStorage.setItem(BILL_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export function loadBillHistory(): BillHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(BILL_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as BillHistoryEntry[]).map((entry) => ({
      ...entry,
      paymentMethod: entry.paymentMethod === 'COD' ? 'COD' : 'TRANSFER',
    }));
  } catch {
    return [];
  }
}

export function saveBillHistory(entries: BillHistoryEntry[]): void {
  try {
    window.localStorage.setItem(BILL_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 50)));
  } catch {
    // ignore storage quota errors
  }
}

export function formatBaht(num: number): string {
  return Math.max(0, Math.round(num)).toLocaleString('th-TH');
}

export function calculateBillTotals(params: {
  items: BillItem[];
  shippingFee: number;
  discount: number;
  paymentMethod: BillPaymentMethod;
  codFee: number;
}) {
  const subtotal = params.items.reduce(
    (sum, item) => sum + Math.max(0, item.qty) * Math.max(0, item.price),
    0,
  );
  const shipping = Math.max(0, params.shippingFee);
  const effectiveCodFee = params.paymentMethod === 'COD' ? Math.max(0, params.codFee) : 0;
  const discount = Math.max(0, params.discount);
  const grandTotal = Math.max(0, subtotal + shipping + effectiveCodFee - discount);
  return { subtotal, shipping, effectiveCodFee, discount, grandTotal };
}

export function buildBillMessage(params: {
  items: BillItem[];
  shippingFee: number;
  discount: number;
  paymentMethod: BillPaymentMethod;
  codFee: number;
  note: string;
  settings: BillSettings;
}): string {
  const { items, shippingFee, discount, paymentMethod, codFee, note, settings } = params;
  const { effectiveCodFee, grandTotal } = calculateBillTotals({
    items,
    shippingFee,
    discount,
    paymentMethod,
    codFee,
  });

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

  lines.push('', `👉 ยอดรวมสุทธิ ${formatBaht(grandTotal)} บาท`);

  const trimmedNote = note.trim();
  if (trimmedNote) {
    lines.push(`หมายเหตุ: ${trimmedNote}`);
  }

  if (paymentMethod === 'TRANSFER') {
    lines.push(
      '',
      '-----------------------------------',
      'ชำระเงินได้ที่',
      `💳 ${settings.bankName}`,
      `เลขที่ : ${settings.accountNumber}`,
      `ชื่อบัญชี : ${settings.accountName}`,
      '',
      settings.footerNote,
    );
  } else {
    lines.push(
      '',
      '-----------------------------------',
      '🚚 รูปแบบการชำระเงิน : เก็บเงินปลายทาง (COD)',
      `ยอดชำระหน้าบ้าน : ${formatBaht(grandTotal)} บาท`,
      '',
      settings.codFooterNote,
    );
  }

  return lines.join('\n');
}
