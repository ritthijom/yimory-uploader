import { Check, RotateCcw, X } from 'lucide-react';
import {
  ORDER_CHANNEL_OPTIONS,
  ORDER_STATUS_META,
  type OrderStatus,
  type Product,
} from '../types/domain';

export type OrderSortOption = 'newest' | 'oldest' | 'submitted_desc' | 'name_asc';

export const ORDER_SORT_OPTIONS: { value: OrderSortOption; label: string }[] = [
  { value: 'newest', label: 'เปิดงานล่าสุดก่อน' },
  { value: 'oldest', label: 'เปิดงานเก่าสุดก่อน' },
  { value: 'submitted_desc', label: 'ส่งรูปล่าสุดก่อน' },
  { value: 'name_asc', label: 'ชื่อลูกค้า (ก–ฮ / A–Z)' },
];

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

interface AdminOrdersFilterSheetProps {
  statusFilter: string;
  channelFilter: string;
  productFilter: string;
  sortBy: OrderSortOption;
  products: Product[];
  statusCounts: Record<string, number>;
  totalMatchingCount: number;
  onChangeStatus: (val: string) => void;
  onChangeChannel: (val: string) => void;
  onChangeProduct: (val: string) => void;
  onChangeSort: (val: OrderSortOption) => void;
  onResetAll: () => void;
  onClose: () => void;
}

export function AdminOrdersFilterSheet({
  statusFilter,
  channelFilter,
  productFilter,
  sortBy,
  products,
  statusCounts,
  totalMatchingCount,
  onChangeStatus,
  onChangeChannel,
  onChangeProduct,
  onChangeSort,
  onResetAll,
  onClose,
}: AdminOrdersFilterSheetProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/40 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="ตัวกรองออเดอร์ลูกค้า"
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle (Mobile) */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-[#DEDBD7]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#EAE8E5] px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-[#302D2B]">ตัวกรองและลำดับการแสดงผล</h2>
            <p className="text-xs text-[#78726D]">เลือกกรองซ้อนกันได้ทุกเงื่อนไข</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างตัวกรอง"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#78726D] transition hover:bg-[#F5F3F0] hover:text-[#302D2B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
          {/* 1. สถานะ */}
          <section>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#78726D]">
              สถานะออเดอร์
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChangeStatus('ALL')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition active:scale-[0.97] ${
                  statusFilter === 'ALL'
                    ? 'border-[#302D2B] bg-[#302D2B] text-white'
                    : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                }`}
              >
                <span>ทุกสถานะ</span>
                <span className="text-xs opacity-75 tabular-nums">({statusCounts.ALL ?? 0})</span>
              </button>
              {ALL_STATUSES.map((st) => {
                const active = statusFilter === st;
                const count = statusCounts[st] ?? 0;
                const isPayment = st === 'PENDING_PAYMENT';
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => onChangeStatus(st)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition active:scale-[0.97] ${
                      active
                        ? isPayment
                          ? 'border-[#E04800] bg-[#FF5500] text-white shadow-[0_3px_10px_rgba(255,85,0,0.35)]'
                          : 'border-[#C65137] bg-[#C65137] text-white'
                        : isPayment
                          ? 'border-[#FF5500]/60 bg-[#FFF3EC] text-[#E04800] font-semibold hover:bg-[#FFE6D6]'
                          : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                    }`}
                  >
                    <span>{ORDER_STATUS_META[st].shortLabel}</span>
                    <span className="text-xs opacity-75 tabular-nums">({count})</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. ช่องทาง */}
          <section>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#78726D]">
              ช่องทางสั่งซื้อ
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChangeChannel('ALL')}
                className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 py-2 text-sm font-medium transition active:scale-[0.97] ${
                  channelFilter === 'ALL'
                    ? 'border-[#302D2B] bg-[#302D2B] text-white'
                    : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                }`}
              >
                ทุกช่องทาง
              </button>
              {ORDER_CHANNEL_OPTIONS.map((ch) => {
                const active = channelFilter === ch.value;
                return (
                  <button
                    key={ch.value}
                    type="button"
                    onClick={() => onChangeChannel(ch.value)}
                    className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 py-2 text-sm font-medium transition active:scale-[0.97] ${
                      active
                        ? 'border-[#C65137] bg-[#C65137] text-white'
                        : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                    }`}
                  >
                    {ch.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. สินค้า */}
          <section>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#78726D]">
              สินค้า
            </h3>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => onChangeProduct('ALL')}
                className={`flex min-h-[44px] w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition ${
                  productFilter === 'ALL'
                    ? 'border-[#C65137]/50 bg-[#FDF6F4] text-[#C65137]'
                    : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                }`}
              >
                <span>ทุกสินค้า</span>
                {productFilter === 'ALL' && <Check className="h-4 w-4 shrink-0" />}
              </button>
              {products.map((p) => {
                const active = productFilter === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onChangeProduct(p.id)}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition ${
                      active
                        ? 'border-[#C65137]/50 bg-[#FDF6F4] text-[#C65137]'
                        : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    {active && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. ลำดับการแสดงผล */}
          <section>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#78726D]">
              ลำดับการแสดงผล
            </h3>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {ORDER_SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeSort(opt.value)}
                    className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition ${
                      active
                        ? 'border-[#302D2B] bg-[#302D2B] text-white'
                        : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="h-4 w-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2.5 border-t border-[#EAE8E5] bg-white px-5 py-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onResetAll}
            className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-full border border-[#EAE8E5] bg-white px-4 text-sm font-semibold text-[#302D2B] transition hover:bg-[#F7F6F4] active:scale-[0.98]"
          >
            <RotateCcw className="h-4 w-4" />
            ล้างตัวกรอง
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[46px] flex-1 items-center justify-center rounded-full bg-[#C65137] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.98]"
          >
            ดูผลลัพธ์ ({totalMatchingCount} ออเดอร์)
          </button>
        </div>
      </div>
    </div>
  );
}
