import type { AdminOrderListItem, Product } from '../types/domain';

export type BillPaymentMethod = 'TRANSFER' | 'COD' | 'SHOPEE_PAY';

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
  footerNote: string;
  codFooterNote: string;
  defaultShipping: number;
  defaultCodFee: number;
}

export interface SavedOrderBill {
  items: BillItem[];
  shippingFee: number;
  discount: number;
  paymentMethod: BillPaymentMethod;
  codFee: number;
  note: string;
  includeUploadLink: boolean;
  grandTotal: number;
  updatedAt: string;
}

export const BILL_SETTINGS_STORAGE_KEY = 'yimory_admin_bill_settings_v1';

export const DEFAULT_BILL_SETTINGS: BillSettings = {
  bankName: 'ธนาคารคลิกซ์ (CLICK)',
  accountNumber: '1664646659',
  accountName: 'นายฤทธิกุล จ๋อมแก้ว',
  footerNote: 'โอนแล้วแจ้งสลิป + ชื่อที่อยู่เบอร์โทรได้เลยครับ 🙏',
  codFooterNote: 'แจ้งชื่อ ที่อยู่ เบอร์โทรสำหรับจัดส่งได้เลยครับ 🙏',
  defaultShipping: 50,
  defaultCodFee: 30,
};

export const PAYMENT_METHOD_OPTIONS: {
  value: BillPaymentMethod;
  label: string;
  shortLabel: string;
}[] = [
  { value: 'TRANSFER', label: 'โอนเงิน', shortLabel: 'โอนเงิน' },
  { value: 'COD', label: 'เก็บปลายทาง', shortLabel: 'ปลายทาง' },
  { value: 'SHOPEE_PAY', label: 'Shopee Pay', shortLabel: 'Shopee Pay' },
];

export function getPaymentMethodLabel(method: BillPaymentMethod): string {
  return PAYMENT_METHOD_OPTIONS.find((opt) => opt.value === method)?.label ?? 'โอนเงิน';
}

export function loadBillSettings(): BillSettings {
  try {
    const raw = window.localStorage.getItem(BILL_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_BILL_SETTINGS;
    return { ...DEFAULT_BILL_SETTINGS, ...(JSON.parse(raw) as Partial<BillSettings>) };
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
  uploadLink?: string | null;
  orderCode?: string | null;
}): string {
  const { items, shippingFee, discount, paymentMethod, codFee, note, settings, uploadLink } = params;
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
  } else if (paymentMethod === 'COD') {
    lines.push(
      '',
      '-----------------------------------',
      '🚚 รูปแบบการชำระเงิน : เก็บเงินปลายทาง (COD)',
      `ยอดชำระหน้าบ้าน : ${formatBaht(grandTotal)} บาท`,
      '',
      settings.codFooterNote,
    );
  } else if (paymentMethod === 'SHOPEE_PAY') {
    // ไม่ต้องใส่ส่วนเลขบัญชี แสดงยอดรวม หมายเหตุ และช่องทาง Shopee Pay
    lines.push('', 'ชำระผ่าน : Shopee Pay');
  }

  if (uploadLink && uploadLink.trim()) {
    lines.push('', '📎 ลิงก์ส่งรูปสำหรับออกแบบชิ้นงาน:', uploadLink.trim());
  }

  return lines.join('\n');
}

export function parseOrderBill(fieldValues?: Record<string, string> | null): SavedOrderBill | null {
  if (!fieldValues?._bill_json) return null;
  try {
    const parsed = JSON.parse(fieldValues._bill_json) as Partial<SavedOrderBill>;
    if (!Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    const method: BillPaymentMethod =
      parsed.paymentMethod === 'COD' || parsed.paymentMethod === 'SHOPEE_PAY'
        ? parsed.paymentMethod
        : 'TRANSFER';
    const items: BillItem[] = parsed.items.map((item, idx) => ({
      id: typeof item.id === 'number' ? item.id : idx + 1,
      name: String(item.name ?? ''),
      qty: Math.max(1, Number(item.qty) || 1),
      price: Math.max(0, Number(item.price) || 0),
    }));
    const shippingFee = Math.max(0, Number(parsed.shippingFee) || 0);
    const discount = Math.max(0, Number(parsed.discount) || 0);
    const codFee = Math.max(0, Number(parsed.codFee) || 0);
    const { grandTotal } = calculateBillTotals({
      items,
      shippingFee,
      discount,
      paymentMethod: method,
      codFee,
    });
    return {
      items,
      shippingFee,
      discount,
      paymentMethod: method,
      codFee,
      note: String(parsed.note ?? ''),
      includeUploadLink: Boolean(parsed.includeUploadLink),
      grandTotal,
      updatedAt: String(parsed.updatedAt ?? ''),
    };
  } catch {
    return null;
  }
}

export function serializeOrderBill(bill: SavedOrderBill): Record<string, string> {
  return {
    _bill_json: JSON.stringify(bill),
    _bill_total: String(Math.max(0, Math.round(bill.grandTotal))),
    _bill_method: bill.paymentMethod,
  };
}

export function buildDefaultItemFromOrder(
  order: AdminOrderListItem,
  products: Product[],
): { name: string; note: string } {
  const product = products.find((p) => p.id === order.product_id);
  const productName = order.products?.name || product?.name || 'กรอบรูปสั่งทำ';

  const variantLabels: string[] = [];
  if (product) {
    for (const v of product.variants ?? []) {
      const val = order.selected_variant?.[v.key];
      if (!val) continue;
      const opt = v.options?.find((o) => o.value === val);
      variantLabels.push(opt?.label ?? val);
    }
  } else {
    for (const [k, v] of Object.entries(order.selected_variant ?? {})) {
      if (!k.startsWith('_') && v) variantLabels.push(v);
    }
  }

  const noteParts = [
    variantLabels.length > 0 ? variantLabels.join(' • ') : '',
    order.customer_note?.trim() || '',
  ].filter(Boolean);

  return {
    name: productName,
    note: noteParts.join(' | '),
  };
}
