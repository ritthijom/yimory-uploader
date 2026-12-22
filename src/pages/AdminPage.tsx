import type { Session } from '@supabase/supabase-js';
import {
  Check,
  Copy,
  Download,
  Eye,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminOrderDetailDrawer } from '../components/AdminOrderDetailDrawer';
import { AnimatedCheckmark } from '../components/AnimatedCheckmark';
import { ScrollReveal } from '../components/ScrollReveal';
import { StatusBadge } from '../components/StatusBadge';
import { YimoryLoader } from '../components/YimoryLoader';
import { YimoryLogo } from '../components/YimoryLogo';
import {
  createAdminOrder,
  fetchAdminExportUrls,
  fetchAdminOrders,
  fetchAdminProducts,
  patchAdminOrder,
} from '../lib/api';
import { exportOrderAsZip } from '../lib/imageUtils';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  ORDER_STATUS_META,
  type AdminOrderListItem,
  type OrderChannel,
  type OrderStatus,
  type Product,
} from '../types/domain';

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

export function AdminPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Login form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  // Dashboard state
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<AdminOrderListItem[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Create order modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newProductId, setNewProductId] = useState('');
  const [newChannel, setNewChannel] = useState<OrderChannel>('FACEBOOK');
  const [newOrderCode, setNewOrderCode] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newExternalRef, setNewExternalRef] = useState('');
  const [newCustomerNote, setNewCustomerNote] = useState('');
  const [createdLink, setCreatedLink] = useState<{
    orderCode: string;
    fullUrl: string;
  } | null>(null);
  const [copiedNewLink, setCopiedNewLink] = useState(false);

  // Export & Detail drawer state
  const [selectedOrderCode, setSelectedOrderCode] = useState<string | null>(null);
  const [exportingCode, setExportingCode] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<string>('');
  const [updatingStatusCode, setUpdatingStatusCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    getSupabaseClient()
      .then(async (supabase) => {
        const { data } = await supabase.auth.getSession();
        if (active) {
          setSession(data.session);
          setAuthReady(true);
        }
        const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (active) setSession(nextSession);
        });
        unsubscribe = () => sub.subscription.unsubscribe();
      })
      .catch((err) => {
        if (active) {
          setAuthError(err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อ Supabase Auth ได้');
          setAuthReady(true);
        }
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const loadDashboardData = useCallback(async () => {
    if (!session?.access_token) return;
    setLoadingOrders(true);
    setDashboardError(null);
    try {
      const [ordersRes, productsRes] = await Promise.all([
        fetchAdminOrders(session.access_token, {
          status: statusFilter,
          q: searchQuery,
        }),
        fetchAdminProducts(session.access_token),
      ]);
      setAdminEmail(ordersRes.admin.email);
      setOrders(ordersRes.orders);
      setProducts(productsRes.products);
      if (productsRes.products.length > 0 && !newProductId) {
        setNewProductId(productsRes.products[0].id);
      }
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'โหลดข้อมูลหลังบ้านไม่สำเร็จ');
    } finally {
      setLoadingOrders(false);
    }
  }, [session?.access_token, statusFilter, searchQuery, newProductId]);

  useEffect(() => {
    if (session?.access_token) {
      void loadDashboardData();
    }
  }, [session?.access_token, statusFilter]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSigningIn(true);
    try {
      const supabase = await getSupabaseClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setAuthError(error.message);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = await getSupabaseClient();
    await supabase.auth.signOut();
    setOrders([]);
    setAdminEmail(null);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !newProductId) return;
    setCreating(true);
    setDashboardError(null);
    try {
      const res = await createAdminOrder(session.access_token, {
        productId: newProductId,
        channel: newChannel,
        orderCode: newOrderCode.trim() || undefined,
        customerName: newCustomerName.trim() || undefined,
        externalRef: newExternalRef.trim() || undefined,
        customerNote: newCustomerNote.trim() || undefined,
      });

      const fullUrl = `${window.location.origin}${res.uploadPath}`;
      setCreatedLink({ orderCode: res.order.order_code, fullUrl });
      setNewOrderCode('');
      setNewCustomerName('');
      setNewExternalRef('');
      setNewCustomerNote('');
      await loadDashboardData();
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'สร้างออเดอร์ไม่สำเร็จ');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyNewLink = async () => {
    if (!createdLink) return;
    try {
      await navigator.clipboard.writeText(createdLink.fullUrl);
      setCopiedNewLink(true);
      setTimeout(() => setCopiedNewLink(false), 2500);
    } catch {
      window.prompt('คัดลอกลิงก์ส่งให้ลูกค้า:', createdLink.fullUrl);
    }
  };

  const handleStatusChange = async (orderCode: string, nextStatus: OrderStatus) => {
    if (!session?.access_token) return;
    setUpdatingStatusCode(orderCode);
    setDashboardError(null);
    try {
      const { order } = await patchAdminOrder(session.access_token, orderCode, {
        status: nextStatus,
      });
      setOrders((prev) =>
        prev.map((item) =>
          item.order_code === orderCode ? { ...item, status: order.status } : item,
        ),
      );
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
    } finally {
      setUpdatingStatusCode(null);
    }
  };

  const handleExportZip = async (orderCode: string) => {
    if (!session?.access_token) return;
    setExportingCode(orderCode);
    setExportProgress('กำลังขอสิทธิ์ดาวน์โหลด...');
    setDashboardError(null);
    try {
      const exportData = await fetchAdminExportUrls(session.access_token, orderCode);
      if (exportData.files.length === 0) {
        setDashboardError(`ออเดอร์ ${orderCode} ยังไม่มีรูปภาพอัปโหลด`);
        return;
      }
      setExportProgress(`กำลังรวมไฟล์ 0/${exportData.files.length}...`);
      await exportOrderAsZip(exportData, (done, total) => {
        setExportProgress(`กำลังรวมไฟล์ ${done}/${total}...`);
      });
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Export ZIP ไม่สำเร็จ');
    } finally {
      setExportingCode(null);
      setExportProgress('');
    }
  };

  if (!authReady) {
    return <YimoryLoader message="กำลังเชื่อมต่อระบบหลังบ้าน YIMORY..." />;
  }

  // Login Screen
  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card-minimal w-full max-w-sm p-6 sm:p-7">
          <div className="mb-6 flex flex-col items-center text-center">
            <YimoryLogo variant="full" size="md" />
            <p className="mt-2 text-xs uppercase tracking-[0.2em] text-yimory-muted">
              Studio Admin
            </p>
          </div>

          {authError && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-yimory-ink">อีเมล</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@yimory.studio"
                className="input-minimal"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-yimory-ink">รหัสผ่าน</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-minimal"
              />
            </div>
            <button type="submit" disabled={signingIn} className="btn-primary w-full py-2.5">
              {signingIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  กำลังเข้าสู่ระบบ...
                </>
              ) : (
                'เข้าสู่ระบบหลังบ้าน'
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-16">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-yimory-border bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <YimoryLogo size="md" />
            <span className="rounded-full bg-yimory-sand px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-yimory-muted">
              Admin
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-xs text-yimory-muted sm:inline-block">
              {adminEmail ?? session.user.email}
            </span>
            <button type="button" onClick={handleSignOut} className="btn-secondary text-xs">
              <LogOut className="h-3.5 w-3.5" />
              ออกจากระบบ
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {/* One-time Created Order Link Banner */}
        {createdLink && (
          <div className="mb-6 rounded-2xl border border-yimory-coral/40 bg-yimory-coral-soft p-5 shadow-soft animate-yimory-pop">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <AnimatedCheckmark size="sm" className="mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-medium uppercase tracking-wider text-yimory-coral">
                    สร้างออเดอร์ {createdLink.orderCode} สำเร็จ (ลิงก์แสดงครั้งเดียว)
                  </p>
                  <p className="mt-1 break-all rounded-lg bg-white/90 px-3 py-2 font-mono text-xs text-yimory-ink">
                    {createdLink.fullUrl}
                  </p>
                  <p className="mt-1.5 text-[11px] text-yimory-muted">
                    กรุณาคัดลอกลิงก์นี้ส่งให้ลูกค้าทันที ระบบเก็บเฉพาะค่าแฮชของ Token เพื่อความปลอดภัย
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" onClick={handleCopyNewLink} className="btn-primary text-xs">
                  {copiedNewLink ? (
                    <>
                      <Check className="h-4 w-4" />
                      คัดลอกแล้ว
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      คัดลอกลิงก์ลูกค้า
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setCreatedLink(null)}
                  className="rounded-full p-2 text-yimory-muted hover:bg-white/80"
                  aria-label="ปิด"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {dashboardError && (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {dashboardError}
          </div>
        )}

        {/* Toolbar */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-yimory-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadDashboardData();
                }}
                placeholder="ค้นหารหัสออเดอร์ / ชื่อลูกค้า / ref..."
                className="input-minimal pl-9"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input-minimal w-auto"
            >
              <option value="ALL">ทุกสถานะ</option>
              {ALL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {ORDER_STATUS_META[st].label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadDashboardData()}
              disabled={loadingOrders}
              className="btn-secondary text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setCreatedLink(null);
              setShowCreateModal(true);
            }}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" />
            สร้างออเดอร์ใหม่
          </button>
        </div>

        {/* Orders List */}
        <ScrollReveal delayMs={60}>
          <div className="card-minimal overflow-hidden">
          {loadingOrders && orders.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-yimory-muted">
              <Loader2 className="h-5 w-5 animate-spin text-yimory-coral" />
              กำลังโหลดคิวออเดอร์...
            </div>
          ) : orders.length === 0 ? (
            <div className="py-16 text-center text-sm text-yimory-muted">
              ยังไม่มีคำสั่งซื้อในเงื่อนไขที่เลือก
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-yimory-border bg-yimory-bg/80 text-xs uppercase tracking-wider text-yimory-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">ออเดอร์</th>
                    <th className="px-4 py-3 font-medium">สินค้า</th>
                    <th className="px-4 py-3 font-medium">ลูกค้า / ช่องทาง</th>
                    <th className="px-4 py-3 font-medium">รูปภาพ</th>
                    <th className="px-4 py-3 font-medium">สถานะ</th>
                    <th className="px-4 py-3 text-right font-medium">จัดการ / Export</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-yimory-border/70">
                  {orders.map((order) => {
                    const isExporting = exportingCode === order.order_code;
                    return (
                      <tr key={order.id} className="hover:bg-yimory-bg/40">
                        <td className="px-4 py-3.5 align-top">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderCode(order.order_code)}
                            className="font-medium text-yimory-ink underline-offset-4 transition hover:text-yimory-coral hover:underline"
                          >
                            {order.order_code}
                          </button>
                          <div className="mt-0.5 text-[11px] text-yimory-muted">
                            {new Date(order.created_at).toLocaleDateString('th-TH', {
                              day: '2-digit',
                              month: 'short',
                              year: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="text-xs font-medium text-yimory-ink">
                            {order.products?.name ?? '-'}
                          </div>
                          <div className="mt-0.5 text-[11px] text-yimory-muted">
                            {Object.entries(order.selected_variant ?? {})
                              .map(([, v]) => v)
                              .join(' • ')}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="text-xs font-medium text-yimory-ink">
                            {order.customer_name || '-'}
                          </div>
                          <div className="mt-0.5 text-[11px] text-yimory-muted">
                            {order.channel}
                            {order.external_ref ? ` • ${order.external_ref}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              order.upload_count >= order.required_slots && order.required_slots > 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-yimory-sand text-yimory-ink'
                            }`}
                          >
                            {order.upload_count}/{order.total_slots}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-col gap-1.5">
                            <StatusBadge status={order.status} />
                            <select
                              disabled={updatingStatusCode === order.order_code}
                              value={order.status}
                              onChange={(e) =>
                                void handleStatusChange(
                                  order.order_code,
                                  e.target.value as OrderStatus,
                                )
                              }
                              className="rounded-lg border border-yimory-border bg-white px-2 py-1 text-xs text-yimory-ink focus:border-yimory-coral focus:outline-none"
                            >
                              {ALL_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {ORDER_STATUS_META[st].label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderCode(order.order_code)}
                              className="btn-secondary px-3 py-1.5 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              ดูรายละเอียด
                            </button>
                            <button
                              type="button"
                              disabled={order.upload_count === 0 || Boolean(exportingCode)}
                              onClick={() => void handleExportZip(order.order_code)}
                              className="btn-secondary px-3 py-1.5 text-xs"
                            >
                              {isExporting ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-yimory-coral" />
                                  {exportProgress}
                                </>
                              ) : (
                                <>
                                  <Download className="h-3.5 w-3.5" />
                                  ZIP
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          </div>
        </ScrollReveal>
      </main>

      {/* Admin Order Detail Drawer */}
      {selectedOrderCode && session?.access_token && (
        <AdminOrderDetailDrawer
          jwt={session.access_token}
          orderCode={selectedOrderCode}
          exporting={exportingCode === selectedOrderCode}
          exportProgress={exportProgress}
          updatingStatus={updatingStatusCode === selectedOrderCode}
          onClose={() => setSelectedOrderCode(null)}
          onStatusChange={handleStatusChange}
          onExportZip={handleExportZip}
          onDeleted={(deletedCode, mode) => {
            if (mode === 'full') {
              setOrders((prev) => prev.filter((o) => o.order_code !== deletedCode));
            } else {
              setOrders((prev) =>
                prev.map((o) =>
                  o.order_code === deletedCode ? { ...o, upload_count: 0 } : o,
                ),
              );
            }
          }}
        />
      )}

      {/* Create Order Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/40 p-4 backdrop-blur-[2px]"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-medium text-yimory-ink">สร้างออเดอร์ใหม่</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-full p-1.5 text-yimory-muted hover:bg-yimory-sand"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                await handleCreateOrder(e);
                setShowCreateModal(false);
              }}
              className="space-y-4"
            >
              <div>
                <label className="mb-1.5 block text-xs font-medium text-yimory-ink">
                  สินค้า (Template)
                </label>
                <select
                  required
                  value={newProductId}
                  onChange={(e) => setNewProductId(e.target.value)}
                  className="input-minimal"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.slug})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-yimory-ink">
                    ช่องทางสั่งซื้อ
                  </label>
                  <select
                    value={newChannel}
                    onChange={(e) => setNewChannel(e.target.value as OrderChannel)}
                    className="input-minimal"
                  >
                    <option value="FACEBOOK">FACEBOOK</option>
                    <option value="SHOPEE">SHOPEE</option>
                    <option value="DIRECT">DIRECT</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-yimory-ink">
                    รหัสออเดอร์ (เว้นว่างเพื่อสุ่มอัตโนมัติ)
                  </label>
                  <input
                    type="text"
                    value={newOrderCode}
                    onChange={(e) => setNewOrderCode(e.target.value)}
                    placeholder="เช่น YM2612-001"
                    className="input-minimal"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-yimory-ink">
                  ชื่อลูกค้า (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="ชื่อเล่นหรือชื่อแชทลูกค้า"
                  className="input-minimal"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-yimory-ink">
                  อ้างอิงภายนอก (เลข Shopee / ชื่อเฟซบุ๊ก)
                </label>
                <input
                  type="text"
                  value={newExternalRef}
                  onChange={(e) => setNewExternalRef(e.target.value)}
                  placeholder="เช่น 261222ABC1234"
                  className="input-minimal"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-yimory-ink">
                  หมายเหตุเบื้องต้น
                </label>
                <textarea
                  rows={2}
                  value={newCustomerNote}
                  onChange={(e) => setNewCustomerNote(e.target.value)}
                  className="input-minimal resize-none"
                />
              </div>

              <button type="submit" disabled={creating} className="btn-primary w-full py-2.5">
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    กำลังสร้างออเดอร์...
                  </>
                ) : (
                  'สร้างออเดอร์และสร้างลิงก์ส่งรูป'
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
