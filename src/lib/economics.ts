import {
  calculateFrame4x6Summary,
  isUnlimitedPairProduct,
  resolveProductBasePrice,
} from './pairPricing';
import {
  ORDER_STATUS_META,
  type AdminOrderListItem,
  type Order,
  type Product,
} from '../types/domain';

export type OrderPaymentMethod = 'TRANSFER' | 'COD';

export interface OrderEconomicsInput {
  subtotal: number;
  shippingFee: number;
  discount: number;
  codFee?: number;
  grandTotal: number;
  paymentMethod?: OrderPaymentMethod;
}

export interface OrderEconomicsResolved {
  subtotal: number;
  shippingFee: number;
  discount: number;
  codFee: number;
  grandTotal: number;
  paymentMethod: OrderPaymentMethod;
  itemCount: number;
  source: 'recorded' | 'estimated';
}

function toSafeMoney(val: unknown): number {
  const n = typeof val === 'number' ? val : parseFloat(String(val ?? ''));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

export function toEconomicsFieldValues(econ: OrderEconomicsInput): Record<string, string> {
  const subtotal = toSafeMoney(econ.subtotal);
  const shippingFee = toSafeMoney(econ.shippingFee);
  const discount = toSafeMoney(econ.discount);
  const codFee = toSafeMoney(econ.codFee ?? 0);
  const grandTotal = Math.max(0, subtotal + shippingFee + codFee - discount);
  return {
    _econ_subtotal: String(subtotal),
    _econ_shipping: String(shippingFee),
    _econ_discount: String(discount),
    _econ_cod: String(codFee),
    _econ_total: String(grandTotal),
    _econ_payment_method: econ.paymentMethod === 'COD' ? 'COD' : 'TRANSFER',
  };
}

type PriceableProduct = {
  slug?: string;
  layout_type?: string;
  layout_config?: Product['layout_config'];
};

export function estimateSingleProductPrice(
  product: PriceableProduct | undefined | null,
  fieldValues?: Record<string, string> | null,
  uploadCount = 0,
): number {
  if (!product) return 0;
  const normalizedProd = {
    slug: product.slug ?? '',
    layout_type: (product.layout_type ?? 'grid') as Product['layout_type'],
    layout_config: product.layout_config ?? {},
  };
  if (isUnlimitedPairProduct(normalizedProd)) {
    const parsedFrames = parseInt(fieldValues?.initial_frame_count ?? '', 10);
    const frameCount =
      uploadCount > 0
        ? uploadCount
        : Number.isFinite(parsedFrames) && parsedFrames >= 2
          ? parsedFrames
          : 2;
    return calculateFrame4x6Summary(frameCount, normalizedProd).promoPrice;
  }
  return resolveProductBasePrice(normalizedProd);
}

export function extractOrderEconomics(
  order: Pick<
    AdminOrderListItem,
    'product_id' | 'field_values' | 'upload_count' | 'bundle_items' | 'products'
  >,
  products: Product[],
): OrderEconomicsResolved {
  const fv = order.field_values ?? {};
  const itemCount =
    order.bundle_items && order.bundle_items.length >= 2 ? order.bundle_items.length : 1;

  const hasRecorded =
    fv._econ_total !== undefined &&
    fv._econ_total !== '' &&
    Number.isFinite(parseFloat(fv._econ_total));

  if (hasRecorded) {
    const subtotal = toSafeMoney(fv._econ_subtotal);
    const shippingFee = toSafeMoney(fv._econ_shipping);
    const discount = toSafeMoney(fv._econ_discount);
    const codFee = toSafeMoney(fv._econ_cod);
    const grandTotal = toSafeMoney(fv._econ_total);
    return {
      subtotal: subtotal || Math.max(0, grandTotal - shippingFee - codFee + discount),
      shippingFee,
      discount,
      codFee,
      grandTotal,
      paymentMethod: fv._econ_payment_method === 'COD' ? 'COD' : 'TRANSFER',
      itemCount,
      source: 'recorded',
    };
  }

  // Fallback estimate for legacy orders created before economics tracking
  const productById = new Map(products.map((p) => [p.id, p]));
  let estimatedSubtotal = 0;

  if (order.bundle_items && order.bundle_items.length >= 2) {
    for (const bi of order.bundle_items) {
      const prod = productById.get(bi.product_id);
      estimatedSubtotal += estimateSingleProductPrice(prod, null, bi.upload_count);
    }
  } else {
    const prod = productById.get(order.product_id) ?? order.products ?? null;
    estimatedSubtotal = estimateSingleProductPrice(prod, fv, order.upload_count);
  }

  return {
    subtotal: estimatedSubtotal,
    shippingFee: 0,
    discount: 0,
    codFee: 0,
    grandTotal: estimatedSubtotal,
    paymentMethod: 'TRANSFER',
    itemCount,
    source: 'estimated',
  };
}

export function extractOrderRecordEconomics(
  order: Order,
  product: Product | null | undefined,
  uploadCount = 0,
  siblingCount = 1,
): OrderEconomicsResolved {
  const fv = order.field_values ?? {};
  const hasRecorded =
    fv._econ_total !== undefined &&
    fv._econ_total !== '' &&
    Number.isFinite(parseFloat(fv._econ_total));

  if (hasRecorded) {
    const subtotal = toSafeMoney(fv._econ_subtotal);
    const shippingFee = toSafeMoney(fv._econ_shipping);
    const discount = toSafeMoney(fv._econ_discount);
    const codFee = toSafeMoney(fv._econ_cod);
    const grandTotal = toSafeMoney(fv._econ_total);
    return {
      subtotal: subtotal || Math.max(0, grandTotal - shippingFee - codFee + discount),
      shippingFee,
      discount,
      codFee,
      grandTotal,
      paymentMethod: fv._econ_payment_method === 'COD' ? 'COD' : 'TRANSFER',
      itemCount: Math.max(1, siblingCount),
      source: 'recorded',
    };
  }

  const estimatedSubtotal = estimateSingleProductPrice(product, fv, uploadCount);
  return {
    subtotal: estimatedSubtotal,
    shippingFee: 0,
    discount: 0,
    codFee: 0,
    grandTotal: estimatedSubtotal,
    paymentMethod: 'TRANSFER',
    itemCount: Math.max(1, siblingCount),
    source: 'estimated',
  };
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadOrdersEconomicsCsv(
  orders: AdminOrderListItem[],
  products: Product[],
  filenamePrefix = 'yimory-order-stats',
): void {
  const header = [
    'วันที่เปิดงาน',
    'รหัสออเดอร์',
    'ชื่อลูกค้า',
    'ช่องทาง',
    'รายการสินค้า',
    'จำนวนชิ้น',
    'สถานะ',
    'วิธีชำระ',
    'ราคาสินค้า (บาท)',
    'ค่าส่ง (บาท)',
    'ส่วนลด (บาท)',
    'ค่าธรรมเนียม COD (บาท)',
    'ยอดสุทธิ (บาท)',
    'ประเภทตัวเลข',
    'รูปบน Cloud R2',
  ];

  const rows = orders.map((order) => {
    const econ = extractOrderEconomics(order, products);
    const productSummary =
      order.bundle_items && order.bundle_items.length >= 2
        ? order.bundle_items
            .map((b, i) => `${i + 1}. ${b.product_name}${b.item_label ? ` (${b.item_label})` : ''}`)
            .join(' + ')
        : order.products?.name ?? '-';
    const dateStr = new Date(order.created_at).toLocaleDateString('th-TH', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

    return [
      dateStr,
      order.order_code,
      order.customer_name || '-',
      order.channel,
      productSummary,
      econ.itemCount,
      ORDER_STATUS_META[order.status]?.label ?? order.status,
      econ.paymentMethod === 'COD' ? 'เก็บปลายทาง' : 'โอนเงิน',
      econ.subtotal,
      econ.shippingFee,
      econ.discount,
      econ.codFee,
      econ.grandTotal,
      econ.source === 'recorded' ? 'บันทึกจริง' : 'ประมาณการ',
      order.upload_count > 0 ? `${order.upload_count} รูป` : 'ล้างรูปแล้ว / ว่าง',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // UTF-8 BOM so Thai renders cleanly in Microsoft Excel & Google Sheets
  const csv = `\uFEFF${header.map(escapeCsvCell).join(',')}\r\n${rows.join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${filenamePrefix}-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
