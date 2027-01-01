import {
  BarChart3,
  CheckCircle2,
  Clock,
  CloudOff,
  Download,
  HardDrive,
  Loader2,
  Package,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { deleteAdminOrder } from '../lib/api';
import {
  downloadOrdersEconomicsCsv,
  extractOrderEconomics,
} from '../lib/economics';
import type {
  AdminOrderListItem,
  OrderStatus,
  Product,
} from '../types/domain';
import { getShortProductName, ProductSymbolIcon } from './ProductSymbolIcon';
import { StatusBadge } from './StatusBadge';

type StatsPeriod = 'today' | '7d' | 'this_month' | 'last_month' | 'all';

const PERIOD_OPTIONS: Array<{ key: StatsPeriod; label: string }> = [
  { key: 'today', label: 'วันนี้' },
  { key: '7d', label: '7 วัน' },
  { key: 'this_month', label: 'เดือนนี้' },
  { key: 'last_month', label: 'เดือนก่อน' },
  { key: 'all', label: 'ทั้งหมด' },
];

const CHANNEL_LABELS: Record<string, { label: string; color: string }> = {
  FB: { label: 'Facebook', color: '#1877F2' },
  LINE: { label: 'LINE OA', color: '#06C755' },
  SP: { label: 'Shopee', color: '#EE4D2D' },
  TM: { label: 'TikTok / อื่นๆ', color: '#302D2B' },
  DIRECT: { label: 'หน้าร้าน / เว็บ', color: '#C65137' },
};

function normalizeChannel(ch: string): string {
  const up = (ch || '').toUpperCase();
  if (up === 'FACEBOOK') return 'FB';
  if (up === 'SHOPEE') return 'SP';
  return up || 'DIRECT';
}

function getDateRange(period: StatsPeriod): { start: number | null; end: number | null } {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === 'today') {
    return { start: startOfToday, end: null };
  }
  if (period === '7d') {
    return { start: startOfToday - 6 * 24 * 60 * 60 * 1000, end: null };
  }
  if (period === 'this_month') {
    return { start: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), end: null };
  }
  if (period === 'last_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
    const end = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return { start, end };
  }
  return { start: null, end: null };
}

function formatMoney(n: number): string {
  return `฿${Math.round(n).toLocaleString('th-TH')}`;
}

interface AdminStatsViewProps {
  jwt: string;
  orders: AdminOrderListItem[];
  products: Product[];
  onOpenOrder: (orderCode: string) => void;
  onCleanedOrderFiles: (cleanedOrderCodes: string[]) => void;
}

export function AdminStatsView({
  jwt,
  orders,
  products,
  onOpenOrder,
  onCleanedOrderFiles,
}: AdminStatsViewProps) {
  const [period, setPeriod] = useState<StatsPeriod>('this_month');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'TRANSFER' | 'COD'>('ALL');

  // Bulk R2 cleanup for shipped orders (keep economic numbers, remove heavy images)
  const [confirmCleanOpen, setConfirmCleanOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanProgress, setCleanProgress] = useState<{ done: number; total: number } | null>(null);
  const [cleanResultMsg, setCleanResultMsg] = useState<string | null>(null);

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const filteredOrders = useMemo(() => {
    const { start, end } = getDateRange(period);
    return orders.filter((o) => {
      const ts = new Date(o.created_at).getTime();
      if (start !== null && ts < start) return false;
      if (end !== null && ts >= end) return false;
      if (channelFilter !== 'ALL' && normalizeChannel(o.channel) !== channelFilter) return false;
      if (paymentFilter !== 'ALL') {
        const pm = o.field_values?._econ_payment_method === 'COD' ? 'COD' : 'TRANSFER';
        if (pm !== paymentFilter) return false;
      }
      return true;
    });
  }, [orders, period, channelFilter, paymentFilter]);

  const stats = useMemo(() => {
    const activeOrders = filteredOrders.filter((o) => o.status !== 'CANCELLED');
    const cancelledCount = filteredOrders.length - activeOrders.length;

    let totalRevenue = 0;
    let totalSubtotal = 0;
    let totalShipping = 0;
    let totalDiscount = 0;
    let totalItems = 0;
    let recordedCount = 0;
    let estimatedCount = 0;

    let pendingPaymentCount = 0;
    let pendingPaymentRevenue = 0;
    let shippedCount = 0;
    let paidRevenue = 0;
    let transferCount = 0;
    let transferRevenue = 0;
    let codCount = 0;
    let codRevenue = 0;

    const statusCounts: Partial<Record<OrderStatus, number>> = {};
    const channelMap = new Map<string, { orders: number; revenue: number }>();
    const productMap = new Map<
      string,
      {
        productId: string;
        name: string;
        slug: string;
        layoutType: string;
        pieces: number;
        orders: number;
        revenue: number;
      }
    >();

    for (const order of activeOrders) {
      const econ = extractOrderEconomics(order, products);
      totalRevenue += econ.grandTotal;
      totalSubtotal += econ.subtotal;
      totalShipping += econ.shippingFee;
      totalDiscount += econ.discount;
      totalItems += econ.itemCount;

      if (econ.source === 'recorded') recordedCount += 1;
      else estimatedCount += 1;

      if (econ.paymentMethod === 'COD') {
        codCount += 1;
        codRevenue += econ.grandTotal;
      } else {
        transferCount += 1;
        transferRevenue += econ.grandTotal;
      }

      statusCounts[order.status] = (statusCounts[order.status] ?? 0) + 1;
      if (order.status === 'PENDING_PAYMENT') {
        pendingPaymentCount += 1;
        pendingPaymentRevenue += econ.grandTotal;
      } else {
        paidRevenue += econ.grandTotal;
      }
      if (order.status === 'SHIPPED') {
        shippedCount += 1;
      }

      const ch = normalizeChannel(order.channel);
      const chCur = channelMap.get(ch) ?? { orders: 0, revenue: 0 };
      chCur.orders += 1;
      chCur.revenue += econ.grandTotal;
      channelMap.set(ch, chCur);

      // Breakdown per product (handles multi-item bundles accurately)
      if (order.bundle_items && order.bundle_items.length >= 2) {
        const sharePerPiece = econ.subtotal / order.bundle_items.length;
        const seenInOrder = new Set<string>();
        for (const bi of order.bundle_items) {
          const prod = productById.get(bi.product_id);
          const cur = productMap.get(bi.product_id) ?? {
            productId: bi.product_id,
            name: prod?.name ?? bi.product_name,
            slug: prod?.slug ?? bi.product_slug,
            layoutType: prod?.layout_type ?? bi.layout_type,
            pieces: 0,
            orders: 0,
            revenue: 0,
          };
          cur.pieces += 1;
          if (!seenInOrder.has(bi.product_id)) {
            cur.orders += 1;
            seenInOrder.add(bi.product_id);
          }
          cur.revenue += sharePerPiece;
          productMap.set(bi.product_id, cur);
        }
      } else {
        const prod = productById.get(order.product_id) ?? order.products;
        const pid = order.product_id;
        const cur = productMap.get(pid) ?? {
          productId: pid,
          name: prod?.name ?? 'สินค้า',
          slug: prod?.slug ?? '',
          layoutType: prod?.layout_type ?? 'grid',
          pieces: 0,
          orders: 0,
          revenue: 0,
        };
        cur.pieces += 1;
        cur.orders += 1;
        cur.revenue += econ.subtotal;
        productMap.set(pid, cur);
      }
    }

    const aov = activeOrders.length > 0 ? Math.round(totalRevenue / activeOrders.length) : 0;

    const channels = Array.from(channelMap.entries())
      .map(([code, v]) => ({
        code,
        label: CHANNEL_LABELS[code]?.label ?? code,
        color: CHANNEL_LABELS[code]?.color ?? '#78726D',
        orders: v.orders,
        revenue: v.revenue,
        sharePct: totalRevenue > 0 ? Math.round((v.revenue / totalRevenue) * 100) : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const topProducts = Array.from(productMap.values()).sort(
      (a, b) => b.revenue - a.revenue || b.pieces - a.pieces,
    );

    // Build trend bars: last 6 months for 'all', otherwise last 7 days or daily in month
    const trendBuckets: Array<{ key: string; label: string; revenue: number; orders: number }> = [];
    const now = new Date();
    if (period === 'all') {
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const label = d.toLocaleDateString('th-TH', { month: 'short' });
        trendBuckets.push({ key, label, revenue: 0, orders: 0 });
      }
      for (const order of activeOrders) {
        const d = new Date(order.created_at);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const bucket = trendBuckets.find((b) => b.key === key);
        if (bucket) {
          bucket.revenue += extractOrderEconomics(order, products).grandTotal;
          bucket.orders += 1;
        }
      }
    } else {
      const daysCount = period === 'today' ? 1 : 7;
      for (let i = daysCount - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const label = d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short' });
        trendBuckets.push({ key, label, revenue: 0, orders: 0 });
      }
      // For this_month / last_month, show last 7 active/recent days or weekly buckets (4 weeks)
      if (period === 'this_month' || period === 'last_month') {
        trendBuckets.length = 0;
        const targetMonth = period === 'this_month' ? now.getMonth() : now.getMonth() - 1;
        const targetYear = new Date(now.getFullYear(), targetMonth, 1).getFullYear();
        const normMonth = new Date(now.getFullYear(), targetMonth, 1).getMonth();
        const weekRanges = [
          { key: 'w1', label: '1–7', min: 1, max: 7 },
          { key: 'w2', label: '8–14', min: 8, max: 14 },
          { key: 'w3', label: '15–21', min: 15, max: 21 },
          { key: 'w4', label: '22–สิ้นเดือน', min: 22, max: 31 },
        ];
        for (const wr of weekRanges) {
          trendBuckets.push({ key: wr.key, label: wr.label, revenue: 0, orders: 0 });
        }
        for (const order of activeOrders) {
          const d = new Date(order.created_at);
          if (d.getFullYear() !== targetYear || d.getMonth() !== normMonth) continue;
          const day = d.getDate();
          const idx = day <= 7 ? 0 : day <= 14 ? 1 : day <= 21 ? 2 : 3;
          trendBuckets[idx].revenue += extractOrderEconomics(order, products).grandTotal;
          trendBuckets[idx].orders += 1;
        }
      } else {
        for (const order of activeOrders) {
          const d = new Date(order.created_at);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          const bucket = trendBuckets.find((b) => b.key === key);
          if (bucket) {
            bucket.revenue += extractOrderEconomics(order, products).grandTotal;
            bucket.orders += 1;
          }
        }
      }
    }

    const maxBucketRevenue = Math.max(1, ...trendBuckets.map((b) => b.revenue));

    return {
      activeCount: activeOrders.length,
      cancelledCount,
      totalRevenue,
      totalSubtotal,
      totalShipping,
      totalDiscount,
      totalItems,
      aov,
      recordedCount,
      estimatedCount,
      pendingPaymentCount,
      pendingPaymentRevenue,
      paidRevenue,
      shippedCount,
      transferCount,
      transferRevenue,
      codCount,
      codRevenue,
      statusCounts,
      channels,
      topProducts,
      trendBuckets,
      maxBucketRevenue,
    };
  }, [filteredOrders, products, productById, period]);

  // All-time Cloud R2 storage stats (only SHIPPED orders with photos still on R2)
  const storageStats = useMemo(() => {
    const shippedWithFiles = orders.filter(
      (o) => o.status === 'SHIPPED' && o.upload_count > 0,
    );
    const totalActivePhotos = orders.reduce((s, o) => s + (o.upload_count || 0), 0);
    const shippedPhotos = shippedWithFiles.reduce((s, o) => s + (o.upload_count || 0), 0);
    return {
      shippedWithFiles,
      shippedPhotos,
      totalActivePhotos,
    };
  }, [orders]);

  const handleBulkCleanShippedImages = async () => {
    if (cleaning || storageStats.shippedWithFiles.length === 0) return;
    setCleaning(true);
    setCleanResultMsg(null);
    const targets = storageStats.shippedWithFiles;
    setCleanProgress({ done: 0, total: targets.length });
    const cleanedCodes: string[] = [];

    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      try {
        await deleteAdminOrder(jwt, target.order_code, 'files_only');
        cleanedCodes.push(target.order_code);
      } catch {
        // continue cleaning remaining orders
      }
      setCleanProgress({ done: i + 1, total: targets.length });
    }

    if (cleanedCodes.length > 0) {
      onCleanedOrderFiles(cleanedCodes);
    }
    setCleaning(false);
    setConfirmCleanOpen(false);
    setCleanProgress(null);
    setCleanResultMsg(
      `ล้างไฟล์รูปบน Cloud R2 ของงานจัดส่งแล้ว ${cleanedCodes.length} ออเดอร์เรียบร้อย (ตัวเลขสถิติยังอยู่ครบ 100%)`,
    );
  };

  const recentOrdersWithMoney = useMemo(
    () =>
      filteredOrders.slice(0, 12).map((o) => ({
        order: o,
        econ: extractOrderEconomics(o, products),
      })),
    [filteredOrders, products],
  );

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header + Export CSV */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-[#302D2B] sm:text-2xl">
            สถิติและยอดขาย
          </h1>
          <p className="mt-0.5 text-xs text-[#78726D]">
            เก็บเฉพาะตัวเลขเศรษฐกิจในฐานข้อมูล · ล้างรูปภาพทิ้งได้โดยสถิติไม่หาย
          </p>
        </div>

        <button
          type="button"
          disabled={filteredOrders.length === 0}
          onClick={() => downloadOrdersEconomicsCsv(filteredOrders, products)}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-xs font-bold text-[#302D2B] shadow-xs transition hover:border-[#C65137]/50 hover:text-[#C65137] active:scale-[0.97] disabled:opacity-45"
        >
          <Download className="h-4 w-4" />
          Export CSV ({filteredOrders.length})
        </button>
      </div>

      {/* Period & Channel Filter Bar */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-white p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition active:scale-[0.97] ${
                  active
                    ? 'bg-[#302D2B] text-white shadow-xs'
                    : 'bg-[#F7F6F4] text-[#5A544F] hover:bg-[#EFECE8]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F0EDE8] pt-2.5">
          <span className="mr-1 text-[11px] font-semibold text-[#78726D]">ช่องทาง:</span>
          {['ALL', 'FB', 'LINE', 'SP', 'TM', 'DIRECT'].map((ch) => {
            const active = channelFilter === ch;
            return (
              <button
                key={ch}
                type="button"
                onClick={() => setChannelFilter(ch)}
                className={`min-h-[30px] rounded-full border px-2.5 text-[11px] font-semibold transition ${
                  active
                    ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                    : 'border-[#EAE8E5] bg-white text-[#5A544F] hover:bg-[#FAF9F7]'
                }`}
              >
                {ch === 'ALL' ? 'ทั้งหมด' : CHANNEL_LABELS[ch]?.label ?? ch}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F0EDE8] pt-2.5">
          <span className="mr-1 text-[11px] font-semibold text-[#78726D]">วิธีชำระ:</span>
          {(
            [
              { key: 'ALL', label: 'ทั้งหมด' },
              { key: 'TRANSFER', label: 'โอนเงิน' },
              { key: 'COD', label: 'ปลายทาง (COD)' },
            ] as const
          ).map((pm) => {
            const active = paymentFilter === pm.key;
            return (
              <button
                key={pm.key}
                type="button"
                onClick={() => setPaymentFilter(pm.key)}
                className={`min-h-[30px] rounded-full border px-2.5 text-[11px] font-semibold transition ${
                  active
                    ? pm.key === 'COD'
                      ? 'border-[#F59E0B] bg-[#FEF3C7] text-[#92400E]'
                      : 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#EAE8E5] bg-white text-[#5A544F] hover:bg-[#FAF9F7]'
                }`}
              >
                {pm.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero KPI Cards (2x2 mobile / 4-col desktop) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#78726D]">ยอดขายรวม</span>
            <TrendingUp className="h-4 w-4 text-[#146145]" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#302D2B] tabular-nums">
            {formatMoney(stats.totalRevenue)}
          </p>
          <p className="mt-1 text-[11px] text-[#78726D]">
            สินค้า {formatMoney(stats.totalSubtotal)}
            {stats.totalShipping > 0 ? ` · ส่ง ${formatMoney(stats.totalShipping)}` : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#78726D]">จำนวนออเดอร์</span>
            <ShoppingBag className="h-4 w-4 text-[#C65137]" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#302D2B] tabular-nums">
            {stats.activeCount}
          </p>
          <p className="mt-1 text-[11px] text-[#78726D]">
            รวม {stats.totalItems} ชิ้นงาน
            {stats.cancelledCount > 0 ? ` (ยกเลิก ${stats.cancelledCount})` : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#78726D]">เฉลี่ยต่อบิล (AOV)</span>
            <BarChart3 className="h-4 w-4 text-[#624696]" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-[#302D2B] tabular-nums">
            {formatMoney(stats.aov)}
          </p>
          <p className="mt-1 text-[11px] text-[#78726D]">
            จัดส่งแล้ว {stats.shippedCount} ออเดอร์
          </p>
        </div>

        <div
          className={`rounded-2xl border p-4 ${
            stats.pendingPaymentCount > 0
              ? 'border-[#FF5500]/45 bg-[#FFF5EE]'
              : 'border-[#EAE8E5] bg-white'
          }`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                stats.pendingPaymentCount > 0 ? 'text-[#C73F00]' : 'text-[#78726D]'
              }`}
            >
              ค้างรอโอนเงิน
            </span>
            <Clock
              className={`h-4 w-4 ${
                stats.pendingPaymentCount > 0 ? 'text-[#FF5500]' : 'text-[#78726D]'
              }`}
            />
          </div>
          <p
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              stats.pendingPaymentCount > 0 ? 'text-[#D64400]' : 'text-[#302D2B]'
            }`}
          >
            {formatMoney(stats.pendingPaymentRevenue)}
          </p>
          <p className="mt-1 text-[11px] text-[#78726D]">
            {stats.pendingPaymentCount > 0
              ? `${stats.pendingPaymentCount} ออเดอร์ · โอนแล้ว ${formatMoney(stats.paidRevenue)}`
              : `โอนครบแล้ว ${formatMoney(stats.paidRevenue)}`}
          </p>
        </div>
      </div>

      {/* Note when legacy orders are estimated */}
      {stats.estimatedCount > 0 && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#EAE8E5] bg-[#FAF9F7] px-3.5 py-2.5 text-xs text-[#5A544F]">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#C65137]" />
          <p>
            มี {stats.estimatedCount} ออเดอร์เก่าที่ยังไม่ได้บันทึกยอดขายจริง ระบบคำนวณประมาณการจากราคาตั้งต้นสินค้าให้ (แตะที่ออเดอร์เพื่อกรอกยอดขายจริงย้อนหลังได้ทุกเมื่อ)
          </p>
        </div>
      )}

      {/* Payment Method Breakdown: โอนเงิน vs ปลายทาง (COD) */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#302D2B]">สัดส่วนวิธีชำระเงิน (โอนเงิน vs ปลายทาง)</h2>
          <span className="text-[11px] font-semibold text-[#78726D]">
            {stats.activeCount} ออเดอร์
          </span>
        </div>

        {(() => {
          const transferPct =
            stats.totalRevenue > 0
              ? Math.round((stats.transferRevenue / stats.totalRevenue) * 100)
              : stats.activeCount > 0
                ? Math.round((stats.transferCount / stats.activeCount) * 100)
                : 0;
          const codPct = stats.activeCount > 0 ? Math.max(0, 100 - transferPct) : 0;

          return (
            <div className="space-y-3">
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#F5F3F0]">
                {stats.transferCount > 0 && (
                  <div
                    style={{ width: `${Math.max(4, transferPct)}%` }}
                    className="bg-[#2563EB] transition-all duration-300"
                    title={`โอนเงิน: ${formatMoney(stats.transferRevenue)} (${transferPct}%)`}
                  />
                )}
                {stats.codCount > 0 && (
                  <div
                    style={{ width: `${Math.max(4, codPct)}%` }}
                    className="bg-[#F59E0B] transition-all duration-300"
                    title={`ปลายทาง: ${formatMoney(stats.codRevenue)} (${codPct}%)`}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF]/65 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D4ED8]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
                      โอนเงิน
                    </span>
                    <span className="text-[11px] font-bold text-[#1D4ED8] tabular-nums">
                      {transferPct}%
                    </span>
                  </div>
                  <p className="mt-1.5 text-lg font-bold text-[#302D2B] tabular-nums">
                    {formatMoney(stats.transferRevenue)}
                  </p>
                  <p className="text-[11px] text-[#5A544F]">{stats.transferCount} ออเดอร์</p>
                </div>

                <div className="rounded-xl border border-[#FDE68A] bg-[#FEF3C7]/65 p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#92400E]">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                      ปลายทาง (COD)
                    </span>
                    <span className="text-[11px] font-bold text-[#92400E] tabular-nums">
                      {codPct}%
                    </span>
                  </div>
                  <p className="mt-1.5 text-lg font-bold text-[#302D2B] tabular-nums">
                    {formatMoney(stats.codRevenue)}
                  </p>
                  <p className="text-[11px] text-[#5A544F]">{stats.codCount} ออเดอร์</p>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Revenue Trend Bar Chart */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#302D2B]">แนวโน้มยอดขาย</h2>
            <p className="text-[11px] text-[#78726D]">
              {period === 'all'
                ? 'ย้อนหลัง 6 เดือนล่าสุด'
                : period === 'this_month' || period === 'last_month'
                  ? 'แบ่งตามสัปดาห์ของเดือน'
                  : 'รายวัน'}
            </p>
          </div>
          <span className="rounded-full bg-[#FAF9F7] px-2.5 py-1 text-[11px] font-semibold text-[#5A544F] tabular-nums">
            รวม {formatMoney(stats.totalRevenue)}
          </span>
        </div>

        <div className="flex h-40 items-end justify-between gap-2 pt-4">
          {stats.trendBuckets.map((b) => {
            const pct = Math.max(b.revenue > 0 ? 10 : 3, Math.round((b.revenue / stats.maxBucketRevenue) * 100));
            return (
              <div key={b.key} className="flex flex-1 flex-col items-center gap-1.5 min-w-0">
                <span className="truncate text-[10px] font-bold text-[#302D2B] tabular-nums">
                  {b.revenue > 0 ? `฿${b.revenue.toLocaleString('th-TH')}` : ''}
                </span>
                <div className="flex h-24 w-full items-end justify-center">
                  <div
                    title={`${b.label}: ${formatMoney(b.revenue)} (${b.orders} ออเดอร์)`}
                    style={{ height: `${pct}%` }}
                    className={`w-full max-w-[44px] rounded-t-xl transition-all duration-300 ${
                      b.revenue > 0
                        ? 'bg-gradient-to-t from-[#C65137] to-[#E28971]'
                        : 'bg-[#F0EDE8]'
                    }`}
                  />
                </div>
                <span className="truncate text-[10.5px] font-medium text-[#78726D]">{b.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2-Column Grid: Top Products + Channel Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Top Products */}
        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 sm:p-5">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#C65137]" />
              <h2 className="text-sm font-bold text-[#302D2B]">สินค้าขายดี</h2>
            </div>
            <span className="text-[11px] font-semibold text-[#78726D]">
              รวม {stats.totalItems} ชิ้น
            </span>
          </div>

          {stats.topProducts.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#78726D]">ยังไม่มีข้อมูลในช่วงเวลานี้</p>
          ) : (
            <div className="space-y-3">
              {stats.topProducts.map((p) => {
                const maxRev = Math.max(1, stats.topProducts[0]?.revenue ?? 1);
                const widthPct = Math.max(8, Math.round((p.revenue / maxRev) * 100));
                return (
                  <div key={p.productId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProductSymbolIcon
                          slug={p.slug}
                          layoutType={p.layoutType}
                          name={p.name}
                          className="h-8 w-8 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#302D2B]">
                            {getShortProductName(p.name)}
                          </p>
                          <p className="text-[11px] text-[#78726D]">
                            {p.pieces} ชิ้น · {p.orders} ออเดอร์
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-[#302D2B] tabular-nums">
                        {formatMoney(p.revenue)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F5F3F0]">
                      <div
                        className="h-full rounded-full bg-[#C65137]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Channel Breakdown */}
        <div className="rounded-2xl border border-[#EAE8E5] bg-white p-4 sm:p-5">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#302D2B]">สัดส่วนตามช่องทาง</h2>
            <span className="text-[11px] font-semibold text-[#78726D]">
              {stats.activeCount} ออเดอร์
            </span>
          </div>

          {stats.channels.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#78726D]">ยังไม่มีข้อมูลในช่วงเวลานี้</p>
          ) : (
            <div className="space-y-3.5">
              {/* Segmented Bar */}
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#F5F3F0]">
                {stats.channels.map((ch) => (
                  <div
                    key={ch.code}
                    style={{
                      width: `${Math.max(4, ch.sharePct)}%`,
                      backgroundColor: ch.color,
                    }}
                    title={`${ch.label}: ${formatMoney(ch.revenue)} (${ch.sharePct}%)`}
                  />
                ))}
              </div>

              <div className="divide-y divide-[#F0EDE8]">
                {stats.channels.map((ch) => (
                  <div key={ch.code} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: ch.color }}
                      />
                      <span className="font-semibold text-[#302D2B]">{ch.label}</span>
                      <span className="text-[#78726D]">{ch.orders} ออเดอร์</span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-bold text-[#302D2B]">{formatMoney(ch.revenue)}</span>
                      <span className="w-9 text-right text-[11px] font-semibold text-[#78726D]">
                        {ch.sharePct}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Cloud Storage Light-Mode Manager (Keep Stats, Wipe Old Photos!) */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-gradient-to-br from-white via-[#FAF9F7] to-[#FDF6F4] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#C65137] shadow-xs ring-1 ring-[#EAE8E5]">
              <HardDrive className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#302D2B]">
                ลดพื้นที่ Cloud R2 (เก็บเฉพาะตัวเลขสถิติ ไม่เก็บรูปค้าง)
              </h2>
              <p className="mt-0.5 text-xs text-[#78726D]">
                ปัจจุบันมีไฟล์รูปบน Cloud ทั้งหมด{' '}
                <strong className="text-[#302D2B]">{storageStats.totalActivePhotos} รูป</strong> ·
                อยู่ในงานที่จัดส่งแล้ว{' '}
                <strong className="text-[#C65137]">
                  {storageStats.shippedWithFiles.length} ออเดอร์ ({storageStats.shippedPhotos} รูป)
                </strong>
              </p>
            </div>
          </div>

          {storageStats.shippedWithFiles.length > 0 ? (
            <button
              type="button"
              disabled={cleaning}
              onClick={() => setConfirmCleanOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#302D2B] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-[#1E1C1B] active:scale-[0.97] disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              ล้างรูปงานจัดส่งแล้ว ({storageStats.shippedWithFiles.length} ออเดอร์)
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E5F6ED] px-3 py-1.5 text-xs font-semibold text-[#146145]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              พื้นที่สะอาด ไม่มีรูปค้างในงานที่ส่งแล้ว
            </span>
          )}
        </div>

        {cleanResultMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED] px-3.5 py-2 text-xs font-semibold text-[#146145]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{cleanResultMsg}</span>
          </div>
        )}

        {confirmCleanOpen && (
          <div className="rounded-xl border border-[#C65137]/35 bg-white p-3.5 text-xs space-y-2.5">
            <p className="font-bold text-[#302D2B]">
              ยืนยันล้างไฟล์รูปบน Cloud R2 ของงานที่ “จัดส่งแล้ว” จำนวน{' '}
              {storageStats.shippedWithFiles.length} ออเดอร์ ({storageStats.shippedPhotos} รูป)?
            </p>
            <p className="text-[#78726D]">
              ระบบจะลบเฉพาะไฟล์รูปภาพเพื่อคืนพื้นที่ Cloud — ชื่อลูกค้า รหัสออเดอร์ รายการสินค้า และตัวเลขยอดขายทั้งหมดจะยังอยู่ครบ 100%
            </p>
            {cleanProgress && (
              <div className="flex items-center gap-2 font-semibold text-[#C65137]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                กำลังล้างรูป {cleanProgress.done}/{cleanProgress.total} ออเดอร์...
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={cleaning}
                onClick={() => setConfirmCleanOpen(false)}
                className="min-h-[38px] rounded-full border border-[#EAE8E5] bg-white px-4 text-xs font-semibold text-[#302D2B]"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={cleaning}
                onClick={() => void handleBulkCleanShippedImages()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-bold text-white hover:bg-[#AE422A] disabled:opacity-50"
              >
                <CloudOff className="h-3.5 w-3.5" />
                ยืนยันล้างเฉพาะรูปภาพ
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Recent Orders Economics Ledger */}
      <div className="rounded-2xl border border-[#EAE8E5] bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#EAE8E5] px-4 py-3.5">
          <h2 className="text-sm font-bold text-[#302D2B]">รายการยอดขายล่าสุดในช่วงนี้</h2>
          <span className="text-[11px] text-[#78726D]">แตะเพื่อดูหรือแก้ไขยอดจริง</span>
        </div>

        {recentOrdersWithMoney.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#78726D]">ไม่พบออเดอร์ในช่วงเวลาที่เลือก</p>
        ) : (
          <div className="divide-y divide-[#EAE8E5]">
            {recentOrdersWithMoney.map(({ order, econ }) => (
              <button
                key={order.id}
                type="button"
                onClick={() => onOpenOrder(order.order_code)}
                className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#FAF9F7]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-[#302D2B]">
                      {order.customer_name || 'ไม่ระบุชื่อลูกค้า'}
                    </p>
                    <StatusBadge status={order.status} compact />
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                        econ.paymentMethod === 'COD'
                          ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#F59E0B]/35'
                          : 'bg-[#EFF6FF] text-[#1D4ED8]'
                      }`}
                    >
                      {econ.paymentMethod === 'COD' ? 'ปลายทาง' : 'โอน'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[#78726D]">
                    {getShortProductName(order.products?.name)}
                    {econ.itemCount >= 2 ? ` (+${econ.itemCount - 1} ชิ้น)` : ''} ·{' '}
                    {normalizeChannel(order.channel)} ·{' '}
                    {new Date(order.created_at).toLocaleDateString('th-TH', {
                      day: '2-digit',
                      month: 'short',
                    })}
                  </p>
                </div>

                <div className="shrink-0 text-right">
                  <p
                    className={`text-sm font-bold tabular-nums ${
                      order.status === 'CANCELLED'
                        ? 'text-[#78726D] line-through'
                        : 'text-[#302D2B]'
                    }`}
                  >
                    {formatMoney(econ.grandTotal)}
                  </p>
                  <p className="text-[10.5px] text-[#78726D]">
                    {econ.source === 'recorded' ? 'ยอดจริง' : 'ประมาณการ'}
                    {order.upload_count === 0 ? ' · ไม่มีรูปค้าง' : ''}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
