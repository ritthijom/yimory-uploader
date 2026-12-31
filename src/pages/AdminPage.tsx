import type { Session } from '@supabase/supabase-js';
import {
  BellRing,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Download,
  Eye,
  Link2,
  Loader2,
  LogOut,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Stamp,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminBillSummaryView } from '../components/AdminBillSummaryView';
import { AdminInstallButton } from '../components/AdminInstallButton';
import { AdminOrderDetailDrawer } from '../components/AdminOrderDetailDrawer';
import { AdminProductVariantsModal } from '../components/AdminProductVariantsModal';
import { AdminWatermarkToolModal } from '../components/AdminWatermarkToolModal';
import { AnimatedCheckmark } from '../components/AnimatedCheckmark';
import { ScrollReveal } from '../components/ScrollReveal';
import { StatusBadge } from '../components/StatusBadge';
import { WarmSelect } from '../components/WarmSelect';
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
import {
  calculateFrame4x6Summary,
  isUnlimitedPairProduct,
  resolveProductBasePrice,
} from '../lib/pairPricing';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  ORDER_CHANNEL_OPTIONS,
  ORDER_STATUS_META,
  type AdminOrderListItem,
  type OrderChannel,
  type OrderStatus,
  type Product,
} from '../types/domain';

const LOCAL_LINKS_STORAGE_KEY = 'yimory_admin_order_links_v1';

function loadCachedLinks(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(LOCAL_LINKS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveCachedLink(orderCode: string, uploadPath: string): void {
  try {
    const current = loadCachedLinks();
    current[orderCode] = uploadPath;
    window.localStorage.setItem(LOCAL_LINKS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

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

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatThaiDate(iso: string): string {
  return new Date(iso).toLocaleDateString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function formatThaiDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function appendOpenExternalParam(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    u.searchParams.set('openExternalBrowser', '1');
    return u.toString();
  } catch {
    return urlStr;
  }
}

function buildCustomerInviteMessage(
  orderCode: string,
  fullUrl: string,
  customerName?: string | null,
  options?: { productName?: string | null; frameCount?: number | null },
): string {
  const linkWithExternal = appendOpenExternalParam(fullUrl);
  const greeting = customerName?.trim()
    ? `สวัสดีค่ะ คุณ ${customerName.trim()} 💛 ขอบคุณที่สั่งทำกรอบรูปกับ YIMORY นะคะ`
    : 'สวัสดีค่ะ 💛 ขอบคุณที่สั่งทำกรอบรูปกับ YIMORY นะคะ';

  if (options?.frameCount && options.frameCount >= 2) {
    const productLine = `${options.productName || 'กรอบขาว 4×6 นิ้ว'} จำนวน ${options.frameCount} กรอบ · ออเดอร์ ${orderCode}`;
    return [
      greeting,
      productLine,
      `เตรียมรูปที่ชอบไว้ ${options.frameCount} รูป แล้วกดลิงก์ด้านล่างเพื่อส่งรูปและกรอกที่อยู่จัดส่งได้เลยค่ะ`,
      '',
      `👇 ${linkWithExternal}`,
      '',
      'หากติดขัดตรงไหน ทักหาแอดมินได้เลยนะคะ 🫶',
    ].join('\n');
  }

  return [
    greeting,
    `กดที่ลิงก์ด้านล่างเพื่อส่งรูปภาพและแจ้งรายละเอียดสำหรับกรอบรูปสั่งทำ (ออเดอร์ ${orderCode}) ได้เลยนะคะ 📸🖼️`,
    '',
    `👇 ${linkWithExternal}`,
    '',
    'หากติดขัดตรงไหน ทักหาแอดมินได้เลยนะคะ 🫶',
  ].join('\n');
}

const PRODUCT_SKU_PREVIEW_MAP: Record<string, string> = {
  'frame-12m': '12FYF',
  'frame-clock-12m': '12CLF',
  'frame-pet-1slot': '01PTF',
  'frame-4x6-pair': '46WF',
};

function buildPreviewOrderCodePrefix(
  product: Product | null,
  orderDate: string,
  frameColor?: string,
): string {
  const [yyyy, mm] = (orderDate || getTodayDateString()).split('-');
  const yymm = `${(yyyy || '').slice(-2)}${mm || ''}`;
  const slug = product?.slug ?? '';
  const sku =
    product?.layout_config?.skuCode ||
    PRODUCT_SKU_PREVIEW_MAP[slug] ||
    (slug.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 5) || 'YMF');
  const defaultColor = product?.variants?.find((v) => v.key === 'frame_color')?.default;
  const resolvedColor = (frameColor || defaultColor || '').toLowerCase();
  const colorCode =
    resolvedColor === 'white'
      ? 'W'
      : resolvedColor === 'natural_wood' || resolvedColor === 'natural'
        ? 'N'
        : resolvedColor
          ? resolvedColor[0].toUpperCase()
          : 'X';
  return `${yymm}${sku}${colorCode}-0001`;
}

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

  // Main Admin Tabs & Modals
  const [activeTab, setActiveTab] = useState<'orders' | 'bill'>('orders');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showVariantsModal, setShowVariantsModal] = useState(false);
  const [showWatermarkModal, setShowWatermarkModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newProductId, setNewProductId] = useState('');
  const [newChannel, setNewChannel] = useState<OrderChannel>('FB');
  const [newOrderDate, setNewOrderDate] = useState<string>(() => getTodayDateString());
  const [newOrderCode, setNewOrderCode] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newExternalRef, setNewExternalRef] = useState('');
  const [newCustomerNote, setNewCustomerNote] = useState('');
  const [newInitialFrameCount, setNewInitialFrameCount] = useState<number>(2);
  const [preselectVariants, setPreselectVariants] = useState(false);
  const [newSelectedVariant, setNewSelectedVariant] = useState<Record<string, string>>({});
  const [createdLink, setCreatedLink] = useState<{
    orderCode: string;
    customerName?: string | null;
    productName?: string | null;
    frameCount?: number | null;
    fullUrl: string;
  } | null>(null);
  const [copiedNewLink, setCopiedNewLink] = useState(false);
  const [copiedRowCode, setCopiedRowCode] = useState<string | null>(null);
  const [cachedLinks, setCachedLinks] = useState<Record<string, string>>(() => loadCachedLinks());

  // Export & Detail drawer state
  const [selectedOrderCode, setSelectedOrderCode] = useState<string | null>(null);
  const [expandedMobileIds, setExpandedMobileIds] = useState<Record<string, boolean>>({});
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

  const selectedCreateProduct = products.find((p) => p.id === newProductId) ?? null;

  useEffect(() => {
    if (!selectedCreateProduct) return;
    // ค่าเริ่มต้นคือ "ให้ลูกค้าเลือกเอง" ทุกหัวข้อ (ว่างไว้) แอดมินค่อยกดเลือกเฉพาะหัวข้อที่ลูกค้ายืนยันในแชท
    setNewSelectedVariant({});
  }, [selectedCreateProduct?.id]);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !newProductId) return;
    setCreating(true);
    setDashboardError(null);
    try {
      const chosenEntries = Object.entries(newSelectedVariant).filter(
        ([k, v]) => !k.startsWith('_') && Boolean(v),
      );
      const selectedVariantPayload =
        preselectVariants && chosenEntries.length > 0
          ? {
              ...Object.fromEntries(chosenEntries),
              _locked_keys: chosenEntries.map(([k]) => k).join(','),
            }
          : undefined;

      const res = await createAdminOrder(session.access_token, {
        productId: newProductId,
        channel: newChannel,
        orderDate: newOrderDate || undefined,
        orderCode: newOrderCode.trim() || undefined,
        customerName: newCustomerName.trim() || undefined,
        externalRef: newExternalRef.trim() || undefined,
        selectedVariant: selectedVariantPayload,
        initialFrameCount: isUnlimitedPairProduct(selectedCreateProduct)
          ? Math.max(2, Math.ceil(newInitialFrameCount / 2) * 2)
          : undefined,
        customerNote: newCustomerNote.trim() || undefined,
      });

      const fullUrl = `${window.location.origin}${res.uploadPath}`;
      saveCachedLink(res.order.order_code, res.uploadPath);
      setCachedLinks((prev) => ({ ...prev, [res.order.order_code]: res.uploadPath }));
      const createdFrameCount = isUnlimitedPairProduct(selectedCreateProduct)
        ? Math.max(2, Math.ceil(newInitialFrameCount / 2) * 2)
        : null;
      setCreatedLink({
        orderCode: res.order.order_code,
        customerName: res.order.customer_name,
        productName: selectedCreateProduct?.name ?? null,
        frameCount: createdFrameCount,
        fullUrl,
      });
      setNewOrderCode('');
      setNewOrderDate(getTodayDateString());
      setNewCustomerName('');
      setNewExternalRef('');
      setNewCustomerNote('');
      setNewInitialFrameCount(2);
      setPreselectVariants(false);
      await loadDashboardData();
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'สร้างออเดอร์ไม่สำเร็จ');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyNewLink = async () => {
    if (!createdLink) return;
    const message = buildCustomerInviteMessage(
      createdLink.orderCode,
      createdLink.fullUrl,
      createdLink.customerName,
      {
        productName: createdLink.productName,
        frameCount: createdLink.frameCount,
      },
    );
    try {
      await navigator.clipboard.writeText(message);
      setCopiedNewLink(true);
      setTimeout(() => setCopiedNewLink(false), 2500);
    } catch {
      window.prompt('คัดลอกข้อความพร้อมลิงก์ส่งให้ลูกค้า:', message);
    }
  };

  const handleCopyRowLink = async (order: AdminOrderListItem) => {
    const path = order.upload_link_path || cachedLinks[order.order_code];
    if (!path) return;
    const fullUrl = path.startsWith('http') ? path : `${window.location.origin}${path}`;
    const is4x6 = isUnlimitedPairProduct(order.products);
    const parsedFrames = parseInt(order.field_values?.initial_frame_count ?? '', 10);
    const message = buildCustomerInviteMessage(order.order_code, fullUrl, order.customer_name, {
      productName: order.products?.name ?? null,
      frameCount: is4x6 ? (Number.isFinite(parsedFrames) && parsedFrames >= 2 ? parsedFrames : 2) : null,
    });
    try {
      await navigator.clipboard.writeText(message);
      setCopiedRowCode(order.order_code);
      setTimeout(() => {
        setCopiedRowCode((cur) => (cur === order.order_code ? null : cur));
      }, 2200);
    } catch {
      window.prompt(`คัดลอกข้อความพร้อมลิงก์ออเดอร์ ${order.order_code}:`, message);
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

      // เมื่อโหลด ZIP สำเร็จ หากออเดอร์ยังอยู่สถานะ SUBMITTED ให้เปลี่ยนเป็น DRAFTING (กำลังออกแบบ) อัตโนมัติเพื่อให้แจ้งเตือนหายไป
      if (exportData.order.status === 'SUBMITTED') {
        try {
          const { order: updated } = await patchAdminOrder(session.access_token, orderCode, {
            status: 'DRAFTING',
          });
          setOrders((prev) =>
            prev.map((item) =>
              item.order_code === orderCode ? { ...item, status: updated.status } : item,
            ),
          );
        } catch {
          // หากเปลี่ยนสถานะอัตโนมัติไม่สำเร็จ แอดมินยังเปลี่ยนเองจาก dropdown ได้
        }
      }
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

  const submittedCount = orders.filter((o) => o.status === 'SUBMITTED').length;

  const handleOpenCreateOrderFromBill = (prefill: { note: string; productName?: string }) => {
    setCreatedLink(null);
    if (prefill.note) setNewCustomerNote(prefill.note);
    if (prefill.productName) {
      const matched = products.find((p) =>
        p.name.toLowerCase().includes(prefill.productName!.toLowerCase()) ||
        prefill.productName!.toLowerCase().includes(p.name.toLowerCase()),
      );
      if (matched) setNewProductId(matched.id);
    }
    setActiveTab('orders');
    setShowCreateModal(true);
  };

  return (
    <div className="min-h-screen pb-28 md:pb-16">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-yimory-border bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <YimoryLogo size="md" />
            <span className="rounded-full bg-yimory-sand px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-yimory-muted">
              Admin
            </span>

            {/* Desktop Main Navigation Tabs */}
            <nav
              aria-label="เมนูหลักหลังบ้าน"
              className="ml-2 hidden items-center gap-1 rounded-full bg-yimory-sand/80 p-1 md:flex"
            >
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                  activeTab === 'orders'
                    ? 'bg-white text-yimory-ink shadow-sm'
                    : 'text-yimory-muted hover:text-yimory-ink'
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                ออเดอร์
                {submittedCount > 0 && (
                  <span className="rounded-full bg-yimory-coral px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                    {submittedCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('bill')}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                  activeTab === 'bill'
                    ? 'bg-white text-yimory-coral shadow-sm'
                    : 'text-yimory-muted hover:text-yimory-ink'
                }`}
              >
                <Receipt className="h-4 w-4" />
                สรุปยอด
              </button>
            </nav>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="hidden text-xs text-yimory-muted lg:inline-block">
              {adminEmail ?? session.user.email}
            </span>
            <AdminInstallButton />
            <button type="button" onClick={handleSignOut} className="btn-secondary px-3.5 py-2 text-xs sm:text-sm">
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">ออกจากระบบ</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-6">
        {activeTab === 'bill' ? (
          <AdminBillSummaryView
            products={products}
            onCreateOrderFromBill={handleOpenCreateOrderFromBill}
            onOpenProductManager={() => setShowVariantsModal(true)}
          />
        ) : (
        <>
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

        {/* แถบแจ้งเตือนเด่นชัดเมื่อมีออเดอร์ที่ลูกค้าส่งรูปเข้ามาแล้ว */}
        {submittedCount > 0 && statusFilter !== 'SUBMITTED' && (
          <button
            type="button"
            onClick={() => setStatusFilter('SUBMITTED')}
            className="mb-5 flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-yimory-coral/50 bg-gradient-to-r from-yimory-coral-soft via-white to-yimory-sun-soft/60 px-4 py-3.5 text-left shadow-soft transition hover:scale-[1.01] active:scale-[0.99]"
          >
            <div className="flex items-center gap-3">
              <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-yimory-coral text-white shadow-sm">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yimory-coral opacity-40" />
                <BellRing className="relative h-5 w-5" />
              </span>
              <div>
                <p className="text-sm sm:text-base font-semibold text-yimory-brown">
                  มี {submittedCount} ออเดอร์ที่ลูกค้าส่งรูปเข้ามาแล้ว!
                </p>
                <p className="text-xs sm:text-sm text-yimory-muted">
                  แตะที่นี่เพื่อกรองดูเฉพาะออเดอร์ที่พร้อมออกแบบและ Export ZIP
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-yimory-coral px-3.5 py-1.5 text-xs sm:text-sm font-medium text-white">
              ดูทั้งหมด
            </span>
          </button>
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

            <WarmSelect
              value={statusFilter}
              onChange={(val) => setStatusFilter(val)}
              title="กรองตามสถานะออเดอร์"
              className="w-40 sm:w-44"
              options={[
                { value: 'ALL', label: 'ทุกสถานะ' },
                ...ALL_STATUSES.map((st) => ({
                  value: st,
                  label: ORDER_STATUS_META[st].label,
                })),
              ]}
            />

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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('bill')}
              className="btn-secondary"
            >
              <Receipt className="h-4 w-4 text-yimory-coral" />
              สรุปยอด
            </button>
            <button
              type="button"
              onClick={() => setShowWatermarkModal(true)}
              className="btn-secondary"
            >
              <Stamp className="h-4 w-4 text-yimory-coral" />
              ติดลายน้ำ
            </button>
            <button
              type="button"
              onClick={() => setShowVariantsModal(true)}
              className="btn-secondary"
            >
              <SlidersHorizontal className="h-4 w-4 text-yimory-coral" />
              สินค้า & ราคา
            </button>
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
            <>
              {/* Mobile View: Expandable Order Cards (ไม่ต้องเลื่อนขวา เห็นสถานะ+ปุ่มสำคัญทันที) */}
              <div className="divide-y divide-yimory-border/80 lg:hidden">
                {orders.map((order) => {
                  const isExporting = exportingCode === order.order_code;
                  const rowLinkPath = order.upload_link_path || cachedLinks[order.order_code];
                  const isRowCopied = copiedRowCode === order.order_code;
                  const isExpanded = Boolean(expandedMobileIds[order.id]);
                  const isSubmitted = order.status === 'SUBMITTED';

                  return (
                    <div
                      key={order.id}
                      className={`p-4 transition-colors ${
                        isSubmitted
                          ? 'border-l-4 border-l-yimory-coral bg-yimory-coral-soft/35'
                          : ''
                      }`}
                    >
                      {/* ส่วนสำคัญมองเห็นทันที: ชื่อลูกค้า, รหัส, วันที่เปิดงาน, สถานะ, จำนวนรูป */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {isSubmitted && (
                              <span
                                className="relative flex h-3 w-3 shrink-0"
                                title="ลูกค้าส่งรูปเข้ามาแล้ว"
                              >
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yimory-coral opacity-75" />
                                <span className="relative inline-flex h-3 w-3 rounded-full bg-yimory-coral" />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedOrderCode(order.order_code)}
                              className="text-base font-semibold text-yimory-ink underline-offset-4 hover:text-yimory-coral hover:underline"
                            >
                              {order.order_code}
                            </button>
                            <span className="inline-flex items-center rounded-md bg-yimory-sand px-2 py-0.5 text-xs font-semibold text-yimory-ink">
                              {order.channel}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-base font-medium text-yimory-brown">
                            {order.customer_name || 'ไม่ระบุชื่อลูกค้า'}
                          </p>
                          {order.products?.name && (
                            <div className="mt-1">
                              <span className="inline-flex max-w-full items-center gap-1 rounded-lg border border-yimory-coral/25 bg-yimory-coral-soft/60 px-2.5 py-0.5 text-xs font-semibold text-yimory-brown">
                                <span className="shrink-0" aria-hidden="true">🖼️</span>
                                <span className="truncate">{order.products.name}</span>
                              </span>
                            </div>
                          )}
                          <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-yimory-muted">
                            <Calendar className="h-3.5 w-3.5" />
                            เปิดงาน: {formatThaiDate(order.created_at)}
                            {order.submitted_at
                              ? ` • ส่งรูป: ${formatThaiDate(order.submitted_at)}`
                              : ''}
                          </p>
                          {(order.field_values?.shipping_name ||
                            order.field_values?.shipping_phone ||
                            order.field_values?.shipping_address) && (
                            <div className="mt-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-2.5 py-1.5 text-xs text-emerald-950">
                              <span className="font-semibold">
                                📦 {order.field_values?.shipping_name || '-'}{' '}
                                {order.field_values?.shipping_phone
                                  ? `(${order.field_values.shipping_phone})`
                                  : ''}
                              </span>
                              {order.field_values?.shipping_address && (
                                <p className="mt-0.5 line-clamp-2 text-[11px] text-emerald-900/80">
                                  {order.field_values.shipping_address}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {isSubmitted ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-yimory-coral px-3 py-1 text-xs font-semibold text-white shadow-sm">
                              <BellRing className="h-3.5 w-3.5" />
                              ส่งรูปแล้ว!
                            </span>
                          ) : (
                            <StatusBadge status={order.status} />
                          )}
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              order.upload_count > 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-yimory-sand text-yimory-ink'
                            }`}
                          >
                            {isUnlimitedPairProduct(order.products)
                              ? order.upload_count > 0
                                ? `${order.upload_count} รูป (฿${calculateFrame4x6Summary(order.upload_count, order.products).promoPrice.toLocaleString('th-TH')})`
                                : 'รอส่งรูป (ไม่จำกัด)'
                              : `รูป ${order.upload_count}/${order.total_slots}`}
                          </span>
                        </div>
                      </div>

                      {/* ปุ่มใช้งานบ่อย (ใหญ่ กดง่าย) */}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!rowLinkPath}
                          onClick={() => void handleCopyRowLink(order)}
                          className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border px-3.5 py-2.5 text-sm font-medium transition-all duration-150 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 ${
                            isRowCopied
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                              : 'border-yimory-coral/50 bg-yimory-coral-soft text-yimory-coral'
                          }`}
                        >
                          {isRowCopied ? (
                            <>
                              <Check className="h-4 w-4" />
                              คัดลอกแล้ว
                            </>
                          ) : (
                            <>
                              <Link2 className="h-4 w-4" />
                              คัดลอกลิงก์
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedOrderCode(order.order_code)}
                          className="btn-secondary flex-1 px-3.5 py-2.5 text-sm"
                        >
                          <Eye className="h-4 w-4" />
                          ดูรายละเอียด
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMobileIds((prev) => ({
                              ...prev,
                              [order.id]: !prev[order.id],
                            }))
                          }
                          aria-label={isExpanded ? 'ซ่อนรายละเอียดเพิ่มเติม' : 'ขยายรายละเอียดเพิ่มเติม'}
                          className="inline-flex items-center justify-center rounded-full border border-yimory-border bg-yimory-bg px-3 py-2.5 text-sm font-medium text-yimory-muted transition active:scale-[0.96]"
                        >
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>
                      </div>

                      {/* ส่วน Expand เพิ่มเติม (สินค้า, เปลี่ยนสถานะ, Export ZIP) */}
                      {isExpanded && (
                        <div className="mt-3 space-y-3 rounded-xl border border-yimory-border/80 bg-yimory-bg/70 p-3.5 text-sm">
                          <div>
                            <p className="font-medium text-yimory-ink">
                              {order.products?.name ?? '-'}
                            </p>
                            <p className="mt-0.5 text-xs text-yimory-muted">
                              {Object.entries(order.selected_variant ?? {})
                                .filter(([k]) => !k.startsWith('_'))
                                .map(([, v]) => v)
                                .join(' • ')}
                              {order.external_ref ? ` • Ref: ${order.external_ref}` : ''}
                            </p>
                            <p className="mt-0.5 text-xs text-yimory-muted">
                              สร้างเมื่อ{' '}
                              {new Date(order.created_at).toLocaleDateString('th-TH', {
                                day: '2-digit',
                                month: 'short',
                                year: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </p>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <WarmSelect
                              disabled={updatingStatusCode === order.order_code}
                              value={order.status}
                              title={`เปลี่ยนสถานะ ${order.order_code}`}
                              compact
                              onChange={(val) =>
                                void handleStatusChange(
                                  order.order_code,
                                  val as OrderStatus,
                                )
                              }
                              options={ALL_STATUSES.map((st) => ({
                                value: st,
                                label: ORDER_STATUS_META[st].label,
                              }))}
                            />
                            <button
                              type="button"
                              disabled={order.upload_count === 0 || Boolean(exportingCode)}
                              onClick={() => void handleExportZip(order.order_code)}
                              className="btn-primary w-full py-2.5 text-sm"
                            >
                              {isExporting ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  {exportProgress}
                                </>
                              ) : (
                                <>
                                  <Download className="h-4 w-4" />
                                  Export ZIP ({order.upload_count} รูป)
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop View: Full Table */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[900px] text-left text-sm sm:text-base">
                <thead className="border-b border-yimory-border bg-yimory-bg/80 text-xs sm:text-sm uppercase tracking-wider text-yimory-muted">
                  <tr>
                    <th className="px-4 py-3.5 font-semibold">ออเดอร์</th>
                    <th className="px-4 py-3.5 font-semibold">สินค้า</th>
                    <th className="px-4 py-3.5 font-semibold">ลูกค้า / ช่องทาง</th>
                    <th className="px-4 py-3.5 font-semibold">รูปภาพ</th>
                    <th className="px-4 py-3.5 font-semibold">สถานะ</th>
                    <th className="px-4 py-3.5 text-right font-semibold">ลิงก์ / จัดการ / Export</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-yimory-border/70">
                  {orders.map((order) => {
                    const isExporting = exportingCode === order.order_code;
                    const rowLinkPath = order.upload_link_path || cachedLinks[order.order_code];
                    const isRowCopied = copiedRowCode === order.order_code;
                    const isSubmitted = order.status === 'SUBMITTED';
                    return (
                      <tr
                        key={order.id}
                        className={
                          isSubmitted
                            ? 'bg-yimory-coral-soft/35 hover:bg-yimory-coral-soft/55'
                            : 'hover:bg-yimory-bg/40'
                        }
                      >
                        <td className="px-4 py-4 align-top">
                          <div className="flex items-center gap-2">
                            {isSubmitted && (
                              <span
                                className="relative flex h-3 w-3 shrink-0"
                                title="ลูกค้าส่งรูปเข้ามาแล้ว"
                              >
                                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yimory-coral opacity-75" />
                                <span className="relative inline-flex h-3 w-3 rounded-full bg-yimory-coral" />
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedOrderCode(order.order_code)}
                              className="text-base font-semibold text-yimory-ink underline-offset-4 transition hover:text-yimory-coral hover:underline"
                            >
                              {order.order_code}
                            </button>
                          </div>
                          <div className="mt-1 inline-flex items-center gap-1 text-xs text-yimory-muted">
                            <Calendar className="h-3.5 w-3.5" />
                            เปิดงาน: {formatThaiDate(order.created_at)}
                          </div>
                          {order.submitted_at && (
                            <div className="mt-0.5 text-xs font-medium text-yimory-coral">
                              ส่งรูป: {formatThaiDateTime(order.submitted_at)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-4 align-top">
                          <div className="text-sm font-medium text-yimory-ink">
                            {order.products?.name ?? '-'}
                          </div>
                          <div className="mt-0.5 text-xs text-yimory-muted">
                            {Object.entries(order.selected_variant ?? {})
                              .filter(([k]) => !k.startsWith('_'))
                              .map(([, v]) => v)
                              .join(' • ')}
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top">
                          <div className="text-sm font-semibold text-yimory-ink">
                            {order.customer_name || '-'}
                          </div>
                          <div className="mt-0.5 text-xs text-yimory-muted">
                            <span className="inline-flex items-center rounded-md bg-yimory-sand px-1.5 py-0.5 font-medium text-yimory-ink">
                              {order.channel}
                            </span>
                            {order.external_ref ? ` • ${order.external_ref}` : ''}
                          </div>
                          {(order.field_values?.shipping_name ||
                            order.field_values?.shipping_phone ||
                            order.field_values?.shipping_address) && (
                            <div className="mt-1.5 max-w-[240px] rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-2 py-1 text-[11px] leading-snug text-emerald-950">
                              <div className="font-semibold">
                                📦 {order.field_values?.shipping_name || '-'}{' '}
                                {order.field_values?.shipping_phone
                                  ? `(${order.field_values.shipping_phone})`
                                  : ''}
                              </div>
                              {order.field_values?.shipping_address && (
                                <div className="line-clamp-2 text-emerald-900/80">
                                  {order.field_values.shipping_address}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-4 align-top">
                          <span
                            className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${
                              order.upload_count >= order.required_slots && order.required_slots > 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-yimory-sand text-yimory-ink'
                            }`}
                          >
                            {isUnlimitedPairProduct(order.products)
                              ? order.upload_count > 0
                                ? `${order.upload_count} รูป (฿${calculateFrame4x6Summary(order.upload_count, order.products).promoPrice.toLocaleString('th-TH')})`
                                : '0 รูป (ไม่จำกัด)'
                              : `${order.upload_count}/${order.total_slots}`}
                          </span>
                        </td>
                        <td className="px-4 py-4 align-top">
                          <div className="flex flex-col gap-2">
                            {isSubmitted ? (
                              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-yimory-coral px-3 py-1 text-xs sm:text-sm font-semibold text-white shadow-sm">
                                <BellRing className="h-3.5 w-3.5" />
                                ส่งรูปแล้ว!
                              </span>
                            ) : (
                              <StatusBadge status={order.status} />
                            )}
                            <WarmSelect
                              disabled={updatingStatusCode === order.order_code}
                              value={order.status}
                              title={`เปลี่ยนสถานะ ${order.order_code}`}
                              compact
                              className="w-40"
                              onChange={(val) =>
                                void handleStatusChange(
                                  order.order_code,
                                  val as OrderStatus,
                                )
                              }
                              options={ALL_STATUSES.map((st) => ({
                                value: st,
                                label: ORDER_STATUS_META[st].label,
                              }))}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-4 text-right align-top">
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={!rowLinkPath}
                              title={
                                rowLinkPath
                                  ? 'คัดลอกลิงก์ส่งให้ลูกค้า'
                                  : 'ออเดอร์เก่าก่อนอัปเดต (ไม่มีลิงก์บันทึกไว้)'
                              }
                              onClick={() => void handleCopyRowLink(order)}
                              className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-all duration-150 hover:scale-[1.02] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 ${
                                isRowCopied
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                  : 'border-yimory-coral/50 bg-yimory-coral-soft text-yimory-coral hover:bg-yimory-coral hover:text-white'
                              }`}
                            >
                              {isRowCopied ? (
                                <>
                                  <Check className="h-4 w-4" />
                                  คัดลอกแล้ว
                                </>
                              ) : (
                                <>
                                  <Link2 className="h-4 w-4" />
                                  คัดลอกลิงก์
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedOrderCode(order.order_code)}
                              className="btn-secondary px-3.5 py-2 text-sm"
                            >
                              <Eye className="h-4 w-4" />
                              ดูรายละเอียด
                            </button>
                            <button
                              type="button"
                              disabled={order.upload_count === 0 || Boolean(exportingCode)}
                              onClick={() => void handleExportZip(order.order_code)}
                              className="btn-secondary px-3.5 py-2 text-sm"
                            >
                              {isExporting ? (
                                <>
                                  <Loader2 className="h-4 w-4 animate-spin text-yimory-coral" />
                                  {exportProgress}
                                </>
                              ) : (
                                <>
                                  <Download className="h-4 w-4" />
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
            </>
          )}
          </div>
        </ScrollReveal>
        </>
        )}
      </main>

      {/* Mobile Floating Bottom Navigation Dock */}
      <nav
        aria-label="แถบเมนูล่างสำหรับมือถือ"
        className="fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-2 pointer-events-none md:hidden"
      >
        <div className="pointer-events-auto mx-auto grid max-w-md grid-cols-3 items-center gap-1 rounded-full border border-white/10 bg-[#141C2B]/95 p-1.5 shadow-[0_12px_32px_rgba(20,28,43,0.32)] backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setActiveTab('orders');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-all duration-200 active:scale-95 ${
              activeTab === 'orders'
                ? 'bg-white text-[#141C2B] shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            <span>ออเดอร์</span>
            {submittedCount > 0 && (
              <span className="rounded-full bg-yimory-coral px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                {submittedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('bill');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-all duration-200 active:scale-95 ${
              activeTab === 'bill'
                ? 'bg-white text-[#141C2B] shadow-sm'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Receipt className="h-4 w-4" />
            <span>สรุปยอด</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCreatedLink(null);
              setShowCreateModal(true);
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-yimory-coral px-3 py-2 text-xs font-semibold text-white shadow-sm transition-all duration-200 hover:bg-yimory-coral-hover active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>เปิดงาน</span>
          </button>
        </div>
      </nav>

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

      {/* Admin Watermark Studio Modal */}
      {showWatermarkModal && (
        <AdminWatermarkToolModal onClose={() => setShowWatermarkModal(false)} />
      )}

      {/* Manage Products, Prices & Variants Modal */}
      {showVariantsModal && session?.access_token && (
        <AdminProductVariantsModal
          jwt={session.access_token}
          products={products}
          onClose={() => setShowVariantsModal(false)}
          onUpdated={(updatedProduct) => {
            setProducts((prev) => {
              if (!updatedProduct.is_active) {
                return prev.filter((p) => p.id !== updatedProduct.id);
              }
              const exists = prev.some((p) => p.id === updatedProduct.id);
              return exists
                ? prev.map((p) => (p.id === updatedProduct.id ? updatedProduct : p))
                : [...prev, updatedProduct];
            });
          }}
          onCreated={(createdProduct) => {
            setProducts((prev) => [...prev, createdProduct]);
            setNewProductId(createdProduct.id);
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
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-xl"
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
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-yimory-ink">
                    สินค้า (Template)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateModal(false);
                      setShowVariantsModal(true);
                    }}
                    className="text-xs font-semibold text-yimory-coral hover:underline"
                  >
                    + เพิ่มสินค้า / แก้ราคา
                  </button>
                </div>
                <WarmSelect
                  value={newProductId}
                  onChange={(val) => setNewProductId(val)}
                  title="เลือกสินค้าสำหรับเปิดออเดอร์"
                  placeholder="เลือกสินค้า..."
                  options={products.map((p) => ({
                    value: p.id,
                    label: p.name,
                    badge: `฿${resolveProductBasePrice(p).toLocaleString('th-TH')}`,
                  }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-yimory-ink">
                    ช่องทางสั่งซื้อ
                  </label>
                  <WarmSelect
                    value={newChannel}
                    onChange={(val) => setNewChannel(val as OrderChannel)}
                    title="เลือกช่องทางสั่งซื้อ"
                    options={ORDER_CHANNEL_OPTIONS.map((ch) => ({
                      value: ch.value,
                      label: ch.label,
                    }))}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-yimory-ink">
                    รหัสออเดอร์ (เว้นว่างให้ระบบรันอัตโนมัติ)
                  </label>
                  <input
                    type="text"
                    value={newOrderCode}
                    onChange={(e) => setNewOrderCode(e.target.value)}
                    placeholder={`อัตโนมัติ เช่น ${buildPreviewOrderCodePrefix(
                      selectedCreateProduct,
                      newOrderDate,
                      preselectVariants ? newSelectedVariant.frame_color : undefined,
                    )}`}
                    className="input-minimal font-mono text-sm"
                  />
                  <p className="mt-1 text-[11px] text-yimory-muted">
                    ระบบสร้างรหัสอัตโนมัติตามเดือน/สินค้า/สีกรอบ (W=ขาว, N=ไม้) และรีเซ็ต -0001 ทุกเดือน
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-yimory-ink">
                    วันที่เปิดงาน
                  </label>
                  <input
                    type="date"
                    value={newOrderDate}
                    onChange={(e) => setNewOrderDate(e.target.value)}
                    className="input-minimal"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-yimory-ink">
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

              {/* Initial Frame Count Picker (เฉพาะสินค้ากรอบขาว 4×6 นิ้ว — แอดมินเลือกจำนวนตั้งต้นให้ลูกค้า และลูกค้าแก้เองทีหลังได้) */}
              {isUnlimitedPairProduct(selectedCreateProduct) && (
                <div className="rounded-2xl border border-yimory-coral/35 bg-yimory-coral-soft/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-yimory-ink">
                        จำนวนกรอบตั้งต้นที่ลูกค้าสั่ง
                      </p>
                      <p className="text-xs text-yimory-muted">
                        เปิดหน้ามาจะได้จำนวนช่องนี้ทันที (ลูกค้าสามารถกดเพิ่ม/ลดเองได้ภายหลัง)
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-yimory-coral shadow-sm tabular-nums">
                      ฿{calculateFrame4x6Summary(newInitialFrameCount, selectedCreateProduct).promoPrice.toLocaleString('th-TH')}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[2, 4, 6, 8, 10, 12, 20].map((cnt) => {
                      const active = newInitialFrameCount === cnt;
                      const price = calculateFrame4x6Summary(cnt, selectedCreateProduct).promoPrice;
                      return (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setNewInitialFrameCount(cnt)}
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95 ${
                            active
                              ? 'border-yimory-coral bg-yimory-coral text-white shadow-sm'
                              : 'border-yimory-border bg-white text-yimory-ink hover:border-yimory-coral/60'
                          }`}
                        >
                          {cnt} กรอบ (฿{price.toLocaleString('th-TH')})
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-yimory-muted">
                      หรือระบุจำนวนกรอบเอง (เป็นคู่):
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={newInitialFrameCount === 0 ? '' : String(newInitialFrameCount)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '');
                        setNewInitialFrameCount(digits ? parseInt(digits, 10) : 0);
                      }}
                      onBlur={() => {
                        setNewInitialFrameCount((cur) =>
                          Math.min(500, Math.max(2, Math.ceil((cur || 2) / 2) * 2)),
                        );
                      }}
                      className="input-minimal w-24 bg-white py-1.5 text-center text-sm font-semibold tabular-nums"
                    />
                    <span className="text-xs text-yimory-muted">กรอบ</span>
                  </div>
                </div>
              )}

              {/* Optional: Admin pre-selects frame options agreed in chat */}
              {selectedCreateProduct && (selectedCreateProduct.variants ?? []).length > 0 && (
                <div className="rounded-2xl border border-yimory-border bg-yimory-bg/70 p-4">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={preselectVariants}
                      onChange={(e) => setPreselectVariants(e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-yimory-border accent-yimory-coral"
                    />
                    <div>
                      <p className="text-sm font-semibold text-yimory-ink">
                        เลือกตัวเลือกกรอบให้ลูกค้าล่วงหน้า (ตามที่ตกลงในแชท)
                      </p>
                      <p className="text-xs text-yimory-muted">
                        กดเลือกเฉพาะหัวข้อที่ลูกค้าตกลงไว้ในแชทได้เลย ส่วนหัวข้อไหนที่ไม่กดเลือก (ปล่อยว่าง) ลูกค้าจะเป็นคนเลือกเองค่ะ
                      </p>
                    </div>
                  </label>

                  {preselectVariants && (
                    <div className="mt-4 space-y-3 border-t border-yimory-border/70 pt-3.5">
                      {selectedCreateProduct.variants.map((variant) => {
                        const chosenValue = newSelectedVariant[variant.key] ?? '';
                        return (
                          <div key={variant.key}>
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <label className="text-xs font-semibold text-yimory-ink">
                                {variant.label}
                              </label>
                              <span
                                className={`text-[11px] font-medium ${
                                  chosenValue ? 'text-emerald-700' : 'text-yimory-muted'
                                }`}
                              >
                                {chosenValue ? 'แอดมินเลือกให้แล้ว' : 'ลูกค้าเลือกเอง'}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setNewSelectedVariant((prev) => {
                                    const next = { ...prev };
                                    delete next[variant.key];
                                    return next;
                                  })
                                }
                                className={`rounded-full border px-3 py-1.5 text-xs sm:text-sm font-medium transition active:scale-95 ${
                                  !chosenValue
                                    ? 'border-yimory-ink/50 bg-yimory-sand text-yimory-ink'
                                    : 'border-yimory-border bg-white text-yimory-muted hover:bg-yimory-sand/60'
                                }`}
                              >
                                ลูกค้าเลือกเอง
                              </button>
                              {variant.options.map((opt) => {
                                const active = chosenValue === opt.value;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() =>
                                      setNewSelectedVariant((prev) => {
                                        if (prev[variant.key] === opt.value) {
                                          const next = { ...prev };
                                          delete next[variant.key];
                                          return next;
                                        }
                                        return {
                                          ...prev,
                                          [variant.key]: opt.value,
                                        };
                                      })
                                    }
                                    className={`rounded-full border px-3.5 py-1.5 text-xs sm:text-sm font-medium transition active:scale-95 ${
                                      active
                                        ? 'border-yimory-coral bg-yimory-coral text-white shadow-sm'
                                        : 'border-yimory-border bg-white text-yimory-ink hover:bg-yimory-sand'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-medium text-yimory-ink">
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
