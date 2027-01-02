import type { Session } from '@supabase/supabase-js';
import {
  BarChart3,
  Bell,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Download,
  Eye,
  LayoutList,
  Link2,
  Loader2,
  LogOut,
  Minus,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Rows3,
  Search,
  SlidersHorizontal,
  Stamp,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminBillSummaryView } from '../components/AdminBillSummaryView';
import { AdminEditOrderModal } from '../components/AdminEditOrderModal';
import { AdminInstallButton } from '../components/AdminInstallButton';
import { AdminOrderDetailDrawer } from '../components/AdminOrderDetailDrawer';
import {
  AdminOrdersFilterSheet,
  ORDER_SORT_OPTIONS,
  type OrderSortOption,
} from '../components/AdminOrdersFilterSheet';
import { AdminProductVariantsModal } from '../components/AdminProductVariantsModal';
import { AdminStatsView } from '../components/AdminStatsView';
import { AdminWatermarkToolModal } from '../components/AdminWatermarkToolModal';
import { AnimatedCheckmark } from '../components/AnimatedCheckmark';
import { ProductSymbolIcon, getShortProductName } from '../components/ProductSymbolIcon';
import { StatusBadge } from '../components/StatusBadge';
import { SwipeableOrderRow } from '../components/SwipeableOrderRow';
import { WarmSelect } from '../components/WarmSelect';
import { YimoryLoader } from '../components/YimoryLoader';
import { YimoryLogo } from '../components/YimoryLogo';
import {
  createAdminOrder,
  fetchAdminExportUrls,
  fetchAdminOrders,
  fetchAdminProducts,
  patchAdminOrder,
  type CreateAdminOrderItemInput,
} from '../lib/api';
import { loadBillSettings, type BillItem } from '../lib/bill';
import type { OrderEconomicsInput, OrderPaymentMethod } from '../lib/economics';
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
const COMPACT_VIEW_STORAGE_KEY = 'yimory_admin_orders_compact_v1';

const ALL_ORDER_STATUSES: OrderStatus[] = [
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

const OTHER_STATUSES: OrderStatus[] = [
  'PENDING_PAYMENT',
  'DRAFTING',
  'WAITING_APPROVAL',
  'APPROVED',
  'PRINTING',
  'SHIPPED',
  'CANCELLED',
];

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

function loadCompactPreference(): boolean {
  try {
    return window.localStorage.getItem(COMPACT_VIEW_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function normalizeChannel(ch: string): string {
  const up = (ch || '').toUpperCase();
  if (up === 'FACEBOOK') return 'FB';
  if (up === 'SHOPEE') return 'SP';
  return up;
}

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

function appendOpenExternalParam(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    u.searchParams.set('openExternalBrowser', '1');
    return u.toString();
  } catch {
    return urlStr;
  }
}

interface CreateOrderItemDraft {
  id: string;
  productId: string;
  quantity: number;
  itemLabel: string;
  initialFrameCount: number;
  preselectVariants: boolean;
  selectedVariant: Record<string, string>;
}

function makeCreateItemDraft(productId: string, quantity = 1): CreateOrderItemDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    productId,
    quantity: Math.max(1, Math.min(20, quantity)),
    itemLabel: '',
    initialFrameCount: 2,
    preselectVariants: false,
    selectedVariant: {},
  };
}

function buildCustomerInviteMessage(
  orderCode: string,
  fullUrl: string,
  customerName?: string | null,
  options?: {
    productName?: string | null;
    frameCount?: number | null;
    bundleItems?: Array<{
      productName: string;
      itemLabel?: string | null;
      frameCount?: number | null;
    }>;
  },
): string {
  const linkWithExternal = appendOpenExternalParam(fullUrl);
  const greeting = customerName?.trim()
    ? `สวัสดีค่ะ คุณ ${customerName.trim()} 💛 ขอบคุณที่สั่งทำกรอบรูปกับ YIMORY นะคะ`
    : 'สวัสดีค่ะ 💛 ขอบคุณที่สั่งทำกรอบรูปกับ YIMORY นะคะ';

  if (options?.bundleItems && options.bundleItems.length >= 2) {
    const itemLines = options.bundleItems.map((it, idx) => {
      const labelPart = it.itemLabel?.trim() ? ` (${it.itemLabel.trim()})` : '';
      const framePart = it.frameCount && it.frameCount >= 2 ? ` · ${it.frameCount} กรอบ` : '';
      return `${idx + 1}. ${it.productName}${labelPart}${framePart}`;
    });
    return [
      greeting,
      `ออเดอร์ ${orderCode} (รวม ${options.bundleItems.length} ชิ้นงานในลิงก์เดียว):`,
      ...itemLines,
      '',
      'กดลิงก์ด้านล่างเพื่อส่งรูปแยกทีละชิ้น และกรอกที่อยู่จัดส่งครั้งเดียวได้เลยนะคะ 📸🖼️',
      `👇 ${linkWithExternal}`,
      '',
      'หากติดขัดตรงไหน ทักหาแอดมินได้เลยนะคะ 🫶',
    ].join('\n');
  }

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

function formatPhotoProgress(order: AdminOrderListItem): { text: string; isComplete: boolean } {
  const isBundle = (order.bundle_items?.length ?? 0) >= 2;
  if (isBundle) {
    const hasUnlimited = order.bundle_items!.some((b) => b.layout_type === 'unlimited_pairs');
    if (hasUnlimited || order.total_slots <= 0) {
      return {
        text: `${order.upload_count} รูป`,
        isComplete: order.status === 'SUBMITTED' || order.upload_count > 0,
      };
    }
    return {
      text: `${order.upload_count}/${order.total_slots}`,
      isComplete: order.upload_count >= order.total_slots,
    };
  }
  if (isUnlimitedPairProduct(order.products)) {
    return {
      text: `${order.upload_count} รูป`,
      isComplete: order.status === 'SUBMITTED' || order.upload_count >= 2,
    };
  }
  const total = order.total_slots > 0 ? order.total_slots : order.required_slots;
  if (total <= 0) {
    return { text: `${order.upload_count} รูป`, isComplete: order.upload_count > 0 };
  }
  return {
    text: `${order.upload_count}/${total}`,
    isComplete: order.upload_count >= total,
  };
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
  const [storeSubmittedCount, setStoreSubmittedCount] = useState<number>(0);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  // Search, Filters & View Preferences
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [productFilter, setProductFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<OrderSortOption>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [compactView, setCompactView] = useState<boolean>(() => loadCompactPreference());

  // Popovers & Sheets
  const [showBellPopover, setShowBellPopover] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showOtherStatusPicker, setShowOtherStatusPicker] = useState(false);
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [desktopRowMenuId, setDesktopRowMenuId] = useState<string | null>(null);

  // Main Admin Tabs & Modals
  const [activeTab, setActiveTab] = useState<'orders' | 'bill' | 'stats'>('orders');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showVariantsModal, setShowVariantsModal] = useState(false);
  const [showWatermarkModal, setShowWatermarkModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createItems, setCreateItems] = useState<CreateOrderItemDraft[]>(() => [
    makeCreateItemDraft(''),
  ]);
  const [newChannel, setNewChannel] = useState<OrderChannel>('FB');
  const [newOrderDate, setNewOrderDate] = useState<string>(() => getTodayDateString());
  const [newOrderCode, setNewOrderCode] = useState('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newExternalRef, setNewExternalRef] = useState('');
  const [newCustomerNote, setNewCustomerNote] = useState('');
  const [newInitialStatus, setNewInitialStatus] = useState<'PENDING_UPLOAD' | 'PENDING_PAYMENT'>(
    'PENDING_UPLOAD',
  );
  const [newEconSubtotal, setNewEconSubtotal] = useState<number>(0);
  const [newEconSubtotalEdited, setNewEconSubtotalEdited] = useState<boolean>(false);
  const [newEconShipping, setNewEconShipping] = useState<number>(50);
  const [newEconDiscount, setNewEconDiscount] = useState<number>(0);
  const [newEconCodFee, setNewEconCodFee] = useState<number>(0);
  const [newEconPaymentMethod, setNewEconPaymentMethod] = useState<OrderPaymentMethod>('TRANSFER');
  const [createdLink, setCreatedLink] = useState<{
    orderCode: string;
    customerName?: string | null;
    productName?: string | null;
    frameCount?: number | null;
    bundleItems?: Array<{
      productName: string;
      itemLabel?: string | null;
      frameCount?: number | null;
    }>;
    fullUrl: string;
  } | null>(null);
  const [copiedNewLink, setCopiedNewLink] = useState(false);
  const [copiedRowCode, setCopiedRowCode] = useState<string | null>(null);
  const [cachedLinks, setCachedLinks] = useState<Record<string, string>>(() => loadCachedLinks());

  // Export, Edit & Detail drawer state
  const [selectedOrderCode, setSelectedOrderCode] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<AdminOrderListItem | null>(null);
  const [swipedRowId, setSwipedRowId] = useState<string | null>(null);
  const [quickStatusTarget, setQuickStatusTarget] = useState<{
    order: AdminOrderListItem;
    anchor?: { top: number; bottom: number; left: number; openUp: boolean };
  } | null>(null);
  const [editToast, setEditToast] = useState<string | null>(null);
  const [pressingOrderId, setPressingOrderId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const [exportingCode, setExportingCode] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<string>('');
  const [updatingStatusCode, setUpdatingStatusCode] = useState<string | null>(null);

  const bellRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const cancelRowLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
    setPressingOrderId(null);
  }, []);

  const startRowLongPress = useCallback(
    (order: AdminOrderListItem, e: React.PointerEvent) => {
      if (e.button !== 0) return;
      cancelRowLongPress();
      longPressTriggeredRef.current = false;
      longPressOriginRef.current = { x: e.clientX, y: e.clientY };
      setPressingOrderId(order.id);
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null;
        longPressTriggeredRef.current = true;
        setPressingOrderId(null);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(25);
          } catch {
            // ignore unsupported vibrate
          }
        }
        setEditingOrder(order);
      }, 480);
    },
    [cancelRowLongPress],
  );

  const moveRowLongPress = useCallback(
    (e: React.PointerEvent) => {
      if (!longPressOriginRef.current || !longPressTimerRef.current) return;
      const dx = e.clientX - longPressOriginRef.current.x;
      const dy = e.clientY - longPressOriginRef.current.y;
      if (Math.hypot(dx, dy) > 10) {
        cancelRowLongPress();
      }
    },
    [cancelRowLongPress],
  );

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Close popovers on outside click / Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setShowBellPopover(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
      setDesktopRowMenuId(null);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowBellPopover(false);
        setShowUserMenu(false);
        setShowOtherStatusPicker(false);
        setDesktopRowMenuId(null);
        setQuickStatusTarget(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const toggleCompactView = () => {
    setCompactView((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COMPACT_VIEW_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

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
      // Load full accessible order set (up to 500) so search, channel, product, and tab counts
      // remain accurate across all pages and instant without losing scroll position.
      const [ordersRes, productsRes] = await Promise.all([
        fetchAdminOrders(session.access_token),
        fetchAdminProducts(session.access_token),
      ]);
      setAdminEmail(ordersRes.admin.email);
      setOrders(ordersRes.orders);
      const localSubCount = ordersRes.orders.filter((o) => o.status === 'SUBMITTED').length;
      setStoreSubmittedCount(
        typeof ordersRes.meta?.storeSubmittedCount === 'number'
          ? ordersRes.meta.storeSubmittedCount
          : localSubCount,
      );
      setProducts(productsRes.products);
      if (productsRes.products.length > 0) {
        const defaultId = productsRes.products[0].id;
        setCreateItems((prev) =>
          prev.length === 0
            ? [makeCreateItemDraft(defaultId)]
            : prev.map((it) => (it.productId ? it : { ...it, productId: defaultId })),
        );
      }
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'โหลดข้อมูลหลังบ้านไม่สำเร็จ');
    } finally {
      setLoadingOrders(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    if (session?.access_token) {
      void loadDashboardData();
    }
  }, [session?.access_token]);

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
    setShowUserMenu(false);
    const supabase = await getSupabaseClient();
    await supabase.auth.signOut();
    setOrders([]);
    setStoreSubmittedCount(0);
    setAdminEmail(null);
  };

  const firstCreateItem = createItems[0] ?? null;
  const primaryCreateProduct =
    products.find((p) => p.id === firstCreateItem?.productId) ?? products[0] ?? null;

  const autoEstimatedSubtotal = useMemo(() => {
    let sum = 0;
    for (const it of createItems) {
      const p = products.find((prod) => prod.id === it.productId);
      if (!p) continue;
      if (isUnlimitedPairProduct(p)) {
        const frames = Math.max(2, Math.ceil((it.initialFrameCount || 2) / 2) * 2);
        sum += calculateFrame4x6Summary(frames, p).promoPrice;
      } else {
        const qty = Math.max(1, Math.min(20, it.quantity || 1));
        sum += resolveProductBasePrice(p) * qty;
      }
    }
    return sum;
  }, [createItems, products]);

  const totalCreatePieces = useMemo(
    () =>
      createItems.reduce((sum, it) => {
        const p = products.find((prod) => prod.id === it.productId);
        return sum + (isUnlimitedPairProduct(p) ? 1 : Math.max(1, Math.min(20, it.quantity || 1)));
      }, 0),
    [createItems, products],
  );

  const effectiveCreateSubtotal = newEconSubtotalEdited ? newEconSubtotal : autoEstimatedSubtotal;
  const effectiveCreateGrandTotal = Math.max(
    0,
    effectiveCreateSubtotal +
      newEconShipping +
      (newEconPaymentMethod === 'COD' ? newEconCodFee : 0) -
      newEconDiscount,
  );

  const updateCreateItem = (
    itemId: string,
    updater: (cur: CreateOrderItemDraft) => CreateOrderItemDraft,
  ) => {
    setCreateItems((prev) => prev.map((it) => (it.id === itemId ? updater(it) : it)));
  };

  const handleAddCreateItem = () => {
    const defaultId = products[0]?.id ?? firstCreateItem?.productId ?? '';
    setCreateItems((prev) => [...prev, makeCreateItemDraft(defaultId)]);
  };

  const handleDuplicateCreateItem = (item: CreateOrderItemDraft) => {
    setCreateItems((prev) => [
      ...prev,
      {
        ...item,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        quantity: 1,
        itemLabel: '',
        selectedVariant: { ...item.selectedVariant },
      },
    ]);
  };

  const handleRemoveCreateItem = (itemId: string) => {
    setCreateItems((prev) => (prev.length <= 1 ? prev : prev.filter((it) => it.id !== itemId)));
  };

  const buildItemVariantPayload = (item: CreateOrderItemDraft): Record<string, string> | undefined => {
    const chosenEntries = Object.entries(item.selectedVariant).filter(
      ([k, v]) => !k.startsWith('_') && Boolean(v),
    );
    if (!item.preselectVariants || chosenEntries.length === 0) return undefined;
    return {
      ...Object.fromEntries(chosenEntries),
      _locked_keys: chosenEntries.map(([k]) => k).join(','),
    };
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = createItems.filter((it) => Boolean(it.productId));
    if (!session?.access_token || validItems.length === 0 || creating) return;
    setCreating(true);
    setDashboardError(null);
    try {
      // Expand each row by its quantity (e.g. รูปวาด+กรอบ 4x6 x2 -> 2 pieces in 1 link)
      const expandedItems: Array<{
        productId: string;
        itemLabel?: string;
        selectedVariant?: Record<string, string>;
        initialFrameCount?: number;
        productName: string;
      }> = [];
      for (const it of validItems) {
        const p = products.find((prod) => prod.id === it.productId) ?? null;
        const isUnlim = isUnlimitedPairProduct(p);
        const qty = isUnlim ? 1 : Math.max(1, Math.min(20, it.quantity || 1));
        const variantPayload = buildItemVariantPayload(it);
        const cleanFrames = isUnlim
          ? Math.max(2, Math.ceil((it.initialFrameCount || 2) / 2) * 2)
          : undefined;
        for (let q = 0; q < qty; q++) {
          const baseLbl = it.itemLabel.trim();
          const pieceLbl =
            qty > 1
              ? baseLbl
                ? `${baseLbl} (${q + 1})`
                : `ชิ้นที่ ${q + 1}`
              : baseLbl || undefined;
          expandedItems.push({
            productId: it.productId,
            itemLabel: pieceLbl,
            selectedVariant: variantPayload,
            initialFrameCount: cleanFrames,
            productName: p?.name ?? 'กรอบรูปสั่งทำ',
          });
        }
      }

      const firstExpanded = expandedItems[0];
      const itemsPayload: CreateAdminOrderItemInput[] | undefined =
        expandedItems.length >= 2
          ? expandedItems.map((ex) => ({
              productId: ex.productId,
              itemLabel: ex.itemLabel,
              selectedVariant: ex.selectedVariant,
              initialFrameCount: ex.initialFrameCount,
            }))
          : undefined;

      const res = await createAdminOrder(session.access_token, {
        productId: firstExpanded.productId,
        items: itemsPayload,
        channel: newChannel,
        orderDate: newOrderDate || undefined,
        orderCode: newOrderCode.trim() || undefined,
        customerName: newCustomerName.trim() || undefined,
        externalRef: newExternalRef.trim() || undefined,
        selectedVariant: firstExpanded.selectedVariant,
        initialFrameCount: firstExpanded.initialFrameCount,
        initialStatus: newInitialStatus,
        customerNote: newCustomerNote.trim() || undefined,
        economics: {
          subtotal: effectiveCreateSubtotal,
          shippingFee: newEconShipping,
          discount: newEconDiscount,
          codFee: newEconPaymentMethod === 'COD' ? newEconCodFee : 0,
          grandTotal: effectiveCreateGrandTotal,
          paymentMethod: newEconPaymentMethod,
        },
      });

      const fullUrl = `${window.location.origin}${res.uploadPath}`;
      saveCachedLink(res.order.order_code, res.uploadPath);
      setCachedLinks((prev) => ({ ...prev, [res.order.order_code]: res.uploadPath }));
      const createdFrameCount =
        expandedItems.length === 1 && firstExpanded.initialFrameCount
          ? firstExpanded.initialFrameCount
          : null;
      const bundleSummaries =
        expandedItems.length >= 2
          ? expandedItems.map((ex) => ({
              productName: ex.productName,
              itemLabel: ex.itemLabel ?? null,
              frameCount: ex.initialFrameCount ?? null,
            }))
          : undefined;

      setCreatedLink({
        orderCode: res.order.order_code,
        customerName: res.order.customer_name,
        productName: firstExpanded.productName ?? null,
        frameCount: createdFrameCount,
        bundleItems: bundleSummaries,
        fullUrl,
      });
      setNewOrderCode('');
      setNewOrderDate(getTodayDateString());
      setNewCustomerName('');
      setNewExternalRef('');
      setNewCustomerNote('');
      setNewInitialStatus('PENDING_UPLOAD');
      setNewEconSubtotal(0);
      setNewEconSubtotalEdited(false);
      setNewEconShipping(50);
      setNewEconDiscount(0);
      setNewEconCodFee(0);
      setNewEconPaymentMethod('TRANSFER');
      setCreateItems([makeCreateItemDraft(products[0]?.id ?? firstExpanded.productId)]);
      await loadDashboardData();
      setShowCreateModal(false);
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
        bundleItems: createdLink.bundleItems,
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
    const bundleItems =
      order.bundle_items && order.bundle_items.length >= 2
        ? order.bundle_items.map((b) => ({
            productName: b.product_name,
            itemLabel: b.item_label,
          }))
        : undefined;
    const message = buildCustomerInviteMessage(order.order_code, fullUrl, order.customer_name, {
      productName: order.products?.name ?? null,
      frameCount:
        !bundleItems && is4x6
          ? Number.isFinite(parsedFrames) && parsedFrames >= 2
            ? parsedFrames
            : 2
          : null,
      bundleItems,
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

  const openQuickStatusPicker = (
    order: AdminOrderListItem,
    triggerEl?: HTMLElement | null,
  ) => {
    if (updatingStatusCode === order.order_code) return;
    setDesktopRowMenuId(null);
    setSwipedRowId(null);
    if (triggerEl && window.innerWidth >= 768) {
      const rect = triggerEl.getBoundingClientRect();
      const openUp = window.innerHeight - rect.bottom < 340;
      const popoverW = 224;
      const left = Math.min(
        window.innerWidth - popoverW - 12,
        Math.max(12, rect.left + rect.width / 2 - popoverW / 2),
      );
      setQuickStatusTarget({
        order,
        anchor: {
          top: rect.top,
          bottom: rect.bottom,
          left,
          openUp,
        },
      });
    } else {
      setQuickStatusTarget({ order });
    }
  };

  const handleQuickPickStatus = async (order: AdminOrderListItem, nextStatus: OrderStatus) => {
    setQuickStatusTarget(null);
    if (order.status === nextStatus) return;
    try {
      await handleStatusChange(order.order_code, nextStatus);
      setEditToast(
        `เปลี่ยนสถานะของ ${order.customer_name || order.order_code} เป็น “${ORDER_STATUS_META[nextStatus].label}” แล้ว`,
      );
      window.setTimeout(() => setEditToast(null), 3200);
    } catch {
      // dashboardError is already set by handleStatusChange
    }
  };

  const handleStatusChange = async (orderCode: string, nextStatus: OrderStatus) => {
    if (!session?.access_token) return;
    if (updatingStatusCode === orderCode) return;
    const previousOrder = orders.find((o) => o.order_code === orderCode);
    const prevStatus = previousOrder?.status;
    setUpdatingStatusCode(orderCode);
    setDashboardError(null);
    try {
      const { order } = await patchAdminOrder(session.access_token, orderCode, {
        status: nextStatus,
      });
      setOrders((prev) =>
        prev.map((item) =>
          item.order_code === orderCode
            ? {
                ...item,
                status: order.status,
                submitted_at: order.submitted_at ?? item.submitted_at,
                shipped_at: order.shipped_at ?? item.shipped_at,
              }
            : item,
        ),
      );
      if (prevStatus && prevStatus !== order.status) {
        if (prevStatus === 'SUBMITTED' && order.status !== 'SUBMITTED') {
          setStoreSubmittedCount((c) => Math.max(0, c - 1));
        } else if (prevStatus !== 'SUBMITTED' && order.status === 'SUBMITTED') {
          setStoreSubmittedCount((c) => c + 1);
        }
      }
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'เปลี่ยนสถานะไม่สำเร็จ');
      throw err;
    } finally {
      setUpdatingStatusCode(null);
    }
  };

  const handleExportZip = async (orderCode: string) => {
    if (!session?.access_token || exportingCode) return;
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
          setStoreSubmittedCount((c) => Math.max(0, c - 1));
        } catch {
          // admin can still change status manually
        }
      }
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Export ZIP ไม่สำเร็จ');
    } finally {
      setExportingCode(null);
      setExportProgress('');
    }
  };

  // Store-wide submitted orders (for Bell notification panel)
  const storeSubmittedOrders = useMemo(
    () => orders.filter((o) => o.status === 'SUBMITTED'),
    [orders],
  );

  // Scoped orders matching search + channel + product (BEFORE status tab)
  // Used to calculate exact tab numbers for ทั้งหมด / ส่งรูปแล้ว / รอรูป / อื่น ๆ
  const scopedWithoutStatus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (channelFilter !== 'ALL' && normalizeChannel(order.channel) !== channelFilter) {
        return false;
      }
      if (productFilter !== 'ALL') {
        const directMatch = order.product_id === productFilter;
        const bundleMatch = (order.bundle_items ?? []).some((b) => b.product_id === productFilter);
        if (!directMatch && !bundleMatch) return false;
      }
      if (q) {
        const payLabel =
          order.field_values?._econ_payment_method === 'COD'
            ? 'cod ปลายทาง เก็บเงินปลายทาง'
            : 'transfer โอน โอนเงิน';
        const haystacks = [
          order.customer_name ?? '',
          order.order_code ?? '',
          order.external_ref ?? '',
          order.products?.name ?? '',
          order.field_values?.shipping_name ?? '',
          order.field_values?.shipping_phone ?? '',
          payLabel,
          ...(order.bundle_items ?? []).flatMap((b) => [
            b.product_name ?? '',
            b.item_label ?? '',
            b.order_code ?? '',
          ]),
        ];
        const matched = haystacks.some((h) => h.toLowerCase().includes(q));
        if (!matched) return false;
      }
      return true;
    });
  }, [orders, searchQuery, channelFilter, productFilter]);

  const scopedStatusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: scopedWithoutStatus.length,
      PENDING_PAYMENT: 0,
      PENDING_UPLOAD: 0,
      SUBMITTED: 0,
      DRAFTING: 0,
      WAITING_APPROVAL: 0,
      APPROVED: 0,
      PRINTING: 0,
      SHIPPED: 0,
      CANCELLED: 0,
      OTHER: 0,
    };
    for (const o of scopedWithoutStatus) {
      counts[o.status] = (counts[o.status] ?? 0) + 1;
      if (OTHER_STATUSES.includes(o.status)) {
        counts.OTHER += 1;
      }
    }
    return counts;
  }, [scopedWithoutStatus]);

  // Final filtered & sorted orders
  const filteredOrders = useMemo(() => {
    const list =
      statusFilter === 'ALL'
        ? scopedWithoutStatus
        : scopedWithoutStatus.filter((o) => o.status === statusFilter);

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      }
      if (sortBy === 'submitted_desc') {
        const ta = a.submitted_at ? new Date(a.submitted_at).getTime() : 0;
        const tb = b.submitted_at ? new Date(b.submitted_at).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
      if (sortBy === 'name_asc') {
        return (a.customer_name || 'ฮฮฮ').localeCompare(b.customer_name || 'ฮฮฮ', 'th');
      }
      // newest
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return sorted;
  }, [scopedWithoutStatus, statusFilter, sortBy]);

  const activeFilterCount =
    (channelFilter !== 'ALL' ? 1 : 0) +
    (productFilter !== 'ALL' ? 1 : 0) +
    (sortBy !== 'newest' ? 1 : 0);

  const hasAnyFilterOrSearch =
    statusFilter !== 'ALL' ||
    channelFilter !== 'ALL' ||
    productFilter !== 'ALL' ||
    sortBy !== 'newest' ||
    searchQuery.trim() !== '';

  const resetAllFilters = () => {
    setStatusFilter('ALL');
    setChannelFilter('ALL');
    setProductFilter('ALL');
    setSortBy('newest');
    setSearchQuery('');
  };

  const isOtherStatusSelected = OTHER_STATUSES.includes(statusFilter as OrderStatus);

  const selectedOrderItem = useMemo(
    () => (selectedOrderCode ? orders.find((o) => o.order_code === selectedOrderCode) ?? null : null),
    [orders, selectedOrderCode],
  );

  if (!authReady) {
    return <YimoryLoader message="กำลังเชื่อมต่อระบบหลังบ้าน YIMORY..." />;
  }

  // Login Screen
  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F7] px-4">
        <div className="w-full max-w-sm rounded-3xl border border-[#EAE8E5] bg-white p-6 shadow-sm sm:p-7">
          <div className="mb-6 flex flex-col items-center text-center">
            <YimoryLogo variant="full" size="md" />
            <p className="mt-2 text-xs font-medium uppercase tracking-[0.2em] text-[#78726D]">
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
              <label className="mb-1.5 block text-xs font-semibold text-[#302D2B]">อีเมล</label>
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
              <label className="mb-1.5 block text-xs font-semibold text-[#302D2B]">รหัสผ่าน</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-minimal"
              />
            </div>
            <button
              type="submit"
              disabled={signingIn}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] disabled:opacity-50"
            >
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

  const matchProductByBillName = (rawName?: string): Product | undefined => {
    if (!rawName?.trim()) return undefined;
    const norm = (s: string) => s.toLowerCase().replace(/×/g, 'x').replace(/\s+/g, ' ').trim();
    const target = norm(rawName);
    return (
      products.find((p) => norm(p.name) === target) ??
      products.find((p) => target.includes(norm(p.name)) || norm(p.name).includes(target))
    );
  };

  const handleOpenCreateOrderFromBill = (prefill: {
    note: string;
    productName?: string;
    items?: BillItem[];
    economics?: OrderEconomicsInput;
  }) => {
    setCreatedLink(null);
    if (prefill.note) setNewCustomerNote(prefill.note);

    if (prefill.economics) {
      setNewEconSubtotal(prefill.economics.subtotal);
      setNewEconSubtotalEdited(true);
      setNewEconShipping(prefill.economics.shippingFee);
      setNewEconDiscount(prefill.economics.discount);
      setNewEconCodFee(prefill.economics.codFee ?? 0);
      setNewEconPaymentMethod(prefill.economics.paymentMethod === 'COD' ? 'COD' : 'TRANSFER');
    } else {
      setNewEconSubtotalEdited(false);
    }

    const billItems = (prefill.items ?? []).filter((bi) => bi.name.trim());
    if (billItems.length > 0 && products.length > 0) {
      const expanded: CreateOrderItemDraft[] = [];
      for (const bi of billItems) {
        const matched = matchProductByBillName(bi.name) ?? products[0];
        if (!matched) continue;
        const qty = Math.max(1, Math.min(20, Math.round(bi.qty || 1)));
        if (isUnlimitedPairProduct(matched)) {
          expanded.push({
            ...makeCreateItemDraft(matched.id, 1),
            initialFrameCount: Math.max(2, qty * 2),
          });
        } else {
          expanded.push(makeCreateItemDraft(matched.id, qty));
        }
      }
      if (expanded.length > 0) {
        setCreateItems(expanded);
      }
    } else if (prefill.productName) {
      const matched = matchProductByBillName(prefill.productName);
      if (matched) {
        setCreateItems([makeCreateItemDraft(matched.id)]);
      }
    }
    setActiveTab('orders');
    setShowCreateModal(true);
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-white text-[#302D2B]">
      {/* =====================================================================
          1. TOP HEADER BAR: Logo + Desktop Nav + Bell (Store-wide Submitted) + User Menu
         ===================================================================== */}
      <header className="sticky top-0 z-30 h-[57px] border-b border-[#EAE8E5] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
          {/* Left: Logo + Desktop Nav */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab('orders');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-2 focus:outline-none"
            >
              <YimoryLogo size="sm" />
              <span className="hidden rounded-full bg-[#F5F3F0] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#78726D] min-[370px]:inline-block">
                Admin
              </span>
            </button>

            {/* Desktop Navigation Tabs (md+) */}
            <nav
              aria-label="เมนูหลักหลังบ้าน"
              className="ml-2 hidden items-center gap-1 md:flex"
            >
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition ${
                  activeTab === 'orders'
                    ? 'bg-[#302D2B] text-white'
                    : 'text-[#66605B] hover:bg-[#F5F3F0] hover:text-[#302D2B]'
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                ออเดอร์
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('bill')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition ${
                  activeTab === 'bill'
                    ? 'bg-[#302D2B] text-white'
                    : 'text-[#66605B] hover:bg-[#F5F3F0] hover:text-[#302D2B]'
                }`}
              >
                <Receipt className="h-4 w-4" />
                สรุปยอด
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('stats')}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition ${
                  activeTab === 'stats'
                    ? 'bg-[#302D2B] text-white'
                    : 'text-[#66605B] hover:bg-[#F5F3F0] hover:text-[#302D2B]'
                }`}
              >
                <BarChart3 className="h-4 w-4" />
                สถิติ
              </button>
              <button
                type="button"
                onClick={() => setShowVariantsModal(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-[#66605B] transition hover:bg-[#F5F3F0] hover:text-[#302D2B]"
              >
                <Package className="h-4 w-4" />
                สินค้า
              </button>
              <button
                type="button"
                onClick={() => setShowWatermarkModal(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-[#66605B] transition hover:bg-[#F5F3F0] hover:text-[#302D2B]"
              >
                <Stamp className="h-4 w-4" />
                ติดลายน้ำ
              </button>
            </nav>
          </div>

          {/* Right: Refresh + Bell + User Menu (Logout lives inside User Menu) */}
          <div className="flex shrink-0 items-center gap-1">
            {/* Refresh button */}
            <button
              type="button"
              onClick={() => void loadDashboardData()}
              disabled={loadingOrders}
              aria-label="รีเฟรชรายการออเดอร์"
              title="รีเฟรช"
              className="flex h-11 w-11 items-center justify-center rounded-full text-[#5A544F] transition hover:bg-[#F5F3F0] hover:text-[#302D2B] active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`h-[18px] w-[18px] ${loadingOrders ? 'animate-spin' : ''}`} />
            </button>

            {/* Bell Notification Button (Store-wide submitted count) */}
            <div ref={bellRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowUserMenu(false);
                  setShowBellPopover((v) => !v);
                }}
                aria-label={`แจ้งเตือนงานส่งรูปแล้ว ${storeSubmittedCount} รายการ`}
                className="relative flex h-11 w-11 items-center justify-center rounded-full text-[#302D2B] transition hover:bg-[#F5F3F0] active:scale-95"
              >
                <Bell className="h-5 w-5" />
                {storeSubmittedCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#C65137] px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white tabular-nums">
                    {storeSubmittedCount > 99 ? '99+' : storeSubmittedCount}
                  </span>
                )}
              </button>

              {showBellPopover && (
                <div className="fixed inset-x-3 top-[62px] z-50 overflow-hidden rounded-2xl border border-[#EAE8E5] bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80">
                  <div className="flex items-center justify-between border-b border-[#EAE8E5] px-4 py-3">
                    <div>
                      <p className="text-sm font-bold text-[#302D2B]">
                        ลูกค้าส่งรูปแล้ว ({storeSubmittedCount})
                      </p>
                      <p className="text-[11px] text-[#78726D]">
                        นับจากออเดอร์ทั้งร้านที่พร้อมโหลด ZIP
                      </p>
                    </div>
                    {storeSubmittedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('orders');
                          setStatusFilter('SUBMITTED');
                          setShowBellPopover(false);
                        }}
                        className="rounded-full bg-[#E5F6ED] px-2.5 py-1 text-xs font-semibold text-[#146145] hover:bg-[#D5F0E2]"
                      >
                        กรองดูทั้งหมด
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 divide-y divide-[#EAE8E5] overflow-y-auto">
                    {storeSubmittedOrders.length === 0 ? (
                      <p className="px-4 py-8 text-center text-xs text-[#78726D]">
                        ไม่มีงานค้างรอโหลดรูปในขณะนี้
                      </p>
                    ) : (
                      storeSubmittedOrders.map((o) => {
                        const prog = formatPhotoProgress(o);
                        return (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => {
                              setActiveTab('orders');
                              setSelectedOrderCode(o.order_code);
                              setShowBellPopover(false);
                            }}
                            className="flex min-h-[56px] w-full items-center justify-between gap-2.5 px-4 py-2.5 text-left transition hover:bg-[#FAF9F7]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-[#302D2B]">
                                {o.customer_name || 'ไม่ระบุชื่อลูกค้า'}
                              </p>
                              <p className="truncate text-xs text-[#78726D]">
                                {getShortProductName(o.products?.name)} · {o.order_code}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-[#E5F6ED] px-2.5 py-0.5 text-xs font-semibold text-[#146145] tabular-nums">
                              {prog.text}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Menu Button (Compact toggle, PWA Install, Sign Out) */}
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowBellPopover(false);
                  setShowUserMenu((v) => !v);
                }}
                aria-label="เมนูผู้ใช้"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[#EAE8E5] bg-[#FAF9F7] text-[#302D2B] transition hover:bg-[#F0EDE8] active:scale-95"
              >
                <User className="h-[18px] w-[18px]" />
              </button>

              <div
                className={
                  showUserMenu
                    ? 'fixed inset-x-3 top-[62px] z-50 overflow-hidden rounded-2xl border border-[#EAE8E5] bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-64'
                    : 'hidden'
                }
              >
                  <div className="border-b border-[#EAE8E5] px-4 py-3">
                    <p className="text-[11px] font-medium text-[#78726D]">บัญชีแอดมิน</p>
                    <p className="truncate text-xs font-semibold text-[#302D2B]">
                      {adminEmail ?? session.user.email}
                    </p>
                  </div>
                  <div className="p-1.5 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        toggleCompactView();
                        setShowUserMenu(false);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-[#302D2B] transition hover:bg-[#F7F6F4]"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {compactView ? (
                          <LayoutList className="h-4 w-4 text-[#78726D]" />
                        ) : (
                          <Rows3 className="h-4 w-4 text-[#78726D]" />
                        )}
                        มุมมองแบบย่อ
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          compactView
                            ? 'bg-[#E5F6ED] text-[#146145]'
                            : 'bg-[#F0F1F2] text-[#515962]'
                        }`}
                      >
                        {compactView ? 'เปิด' : 'ปิด'}
                      </span>
                    </button>

                    <AdminInstallButton menuItem onAfterClick={() => setShowUserMenu(false)} />

                    <div className="my-1 border-t border-[#EAE8E5]" />

                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-[#A5323A] transition hover:bg-[#FDECEC]"
                    >
                      <LogOut className="h-4 w-4" />
                      ออกจากระบบ
                    </button>
                  </div>
                </div>
            </div>
          </div>
        </div>
      </header>

      {/* =====================================================================
          MAIN CONTENT
         ===================================================================== */}
      {activeTab === 'bill' ? (
        <main className="mx-auto max-w-6xl bg-[#FCF9F5] px-4 pt-5 pb-28 sm:px-6 md:pb-12">
          <AdminBillSummaryView
            products={products}
            onCreateOrderFromBill={handleOpenCreateOrderFromBill}
            onOpenProductManager={() => setShowVariantsModal(true)}
          />
        </main>
      ) : activeTab === 'stats' ? (
        <main className="mx-auto max-w-6xl bg-[#FAF9F7] px-4 pt-5 pb-28 sm:px-6 md:pb-12">
          <AdminStatsView
            jwt={session.access_token}
            orders={orders}
            products={products}
            onOpenOrder={(code) => setSelectedOrderCode(code)}
            onCleanedOrderFiles={(cleanedCodes) => {
              const cleanedSet = new Set(cleanedCodes);
              setOrders((prev) =>
                prev.map((o) =>
                  cleanedSet.has(o.order_code)
                    ? {
                        ...o,
                        upload_count: 0,
                        bundle_items: o.bundle_items?.map((b) => ({ ...b, upload_count: 0 })),
                      }
                    : o,
                ),
              );
            }}
          />
        </main>
      ) : (
        <main className="mx-auto max-w-6xl pb-28 md:pb-12">
          {/* 2. Page Heading Row: "ออเดอร์ลูกค้า" + Single "+ สร้างออเดอร์" Button */}
          <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
            <h1 className="text-[22px] font-bold tracking-tight text-[#302D2B] sm:text-2xl">
              ออเดอร์ลูกค้า
            </h1>
            <button
              type="button"
              onClick={() => {
                setCreatedLink(null);
                setShowCreateModal(true);
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#C65137] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] active:scale-[0.97]"
            >
              <Plus className="h-4 w-4" />
              <span>สร้างออเดอร์</span>
            </button>
          </div>

          {/* One-time Created Order Link Banner */}
          {createdLink && (
            <div className="mx-4 mb-3 rounded-2xl border border-[#C65137]/35 bg-[#FDF6F4] p-4 sm:mx-6 animate-yimory-pop">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <AnimatedCheckmark size="sm" className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#C65137]">
                      สร้างออเดอร์ {createdLink.orderCode} สำเร็จ
                    </p>
                    <p className="mt-1 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-[#302D2B] ring-1 ring-[#EAE8E5]">
                      {createdLink.fullUrl}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyNewLink()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#C65137] px-4 text-xs font-semibold text-white hover:bg-[#AE422A]"
                  >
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
                    className="flex h-11 w-11 items-center justify-center rounded-full text-[#78726D] hover:bg-white"
                    aria-label="ปิด"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {editToast && (
            <div className="mx-4 mb-3 flex items-center justify-between gap-2 rounded-xl border border-[#C5E9D6] bg-[#E5F6ED] px-4 py-2.5 text-xs font-semibold text-[#146145] sm:mx-6">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 shrink-0" />
                {editToast}
              </span>
              <button
                type="button"
                onClick={() => setEditToast(null)}
                className="p-1 text-[#146145]"
                aria-label="ปิดข้อความ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {dashboardError && (
            <div className="mx-4 mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 sm:mx-6">
              <span>{dashboardError}</span>
              <button
                type="button"
                onClick={() => setDashboardError(null)}
                className="p-1 text-rose-700"
                aria-label="ปิดข้อความแจ้งเตือน"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* 3. STICKY SEARCH + FILTER + SINGLE-ROW STATUS TABS */}
          <div className="sticky top-[57px] z-20 border-b border-[#EAE8E5] bg-white/95 backdrop-blur-md">
            <div className="px-3 pt-2 pb-2 min-[360px]:px-4 sm:px-6">
              {/* Row 1: Search Input + Filter Button */}
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C8681]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อลูกค้า หรือรหัสออเดอร์..."
                    aria-label="ค้นหาชื่อลูกค้าหรือรหัสออเดอร์"
                    className="min-h-[44px] w-full rounded-xl border border-[#EAE8E5] bg-[#F7F6F4] pl-10 pr-9 text-sm text-[#302D2B] placeholder:text-[#8C8681] transition focus:border-[#C65137] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C65137]/15"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="ล้างคำค้นหา"
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#8C8681] hover:bg-[#EAE8E5]/70 hover:text-[#302D2B]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowFilterSheet(true)}
                  aria-label="เปิดตัวกรอง"
                  className={`relative inline-flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition active:scale-[0.97] ${
                    activeFilterCount > 0
                      ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                      : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  <span className="hidden sm:inline">กรอง</span>
                  {activeFilterCount > 0 && (
                    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#C65137] px-1 text-[11px] font-bold text-white tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Row 2: Single-Row Status Tabs: ทั้งหมด / ส่งรูปแล้ว / รอรูป / อื่น ๆ */}
              <div
                role="tablist"
                aria-label="กรองตามสถานะออเดอร์"
                className="mt-2.5 flex items-center gap-1 sm:gap-1.5"
              >
                {[
                  { key: 'ALL', label: 'ทั้งหมด', count: scopedStatusCounts.ALL ?? 0 },
                  { key: 'SUBMITTED', label: 'ส่งรูปแล้ว', count: scopedStatusCounts.SUBMITTED ?? 0 },
                  {
                    key: 'PENDING_UPLOAD',
                    label: 'รอรูป',
                    count: scopedStatusCounts.PENDING_UPLOAD ?? 0,
                  },
                ].map((tab) => {
                  const active = statusFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(tab.key)}
                      className={`inline-flex min-h-[44px] flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold transition min-[360px]:px-2.5 min-[360px]:text-xs sm:flex-none sm:px-3.5 sm:text-sm ${
                        active
                          ? 'bg-[#302D2B] text-white'
                          : 'bg-[#F7F6F4] text-[#5A544F] hover:bg-[#EFECE8]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`text-[11px] tabular-nums ${
                          active ? 'text-white/80' : 'text-[#8C8681]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}

                {/* Tab 4: "อื่น ๆ" (shows selected status label when picked) */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={isOtherStatusSelected}
                  onClick={() => setShowOtherStatusPicker(true)}
                  className={`inline-flex min-h-[44px] min-w-0 flex-auto items-center justify-center gap-0.5 whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold transition min-[360px]:gap-1 min-[360px]:px-2.5 min-[360px]:text-xs sm:flex-none sm:px-3.5 sm:text-sm ${
                    statusFilter === 'PENDING_PAYMENT'
                      ? 'bg-[#FF5500] text-white shadow-[0_2px_10px_rgba(255,85,0,0.35)]'
                      : isOtherStatusSelected
                        ? 'bg-[#C65137] text-white'
                        : 'bg-[#F7F6F4] text-[#5A544F] hover:bg-[#EFECE8]'
                  }`}
                >
                  <span className="truncate">
                    {isOtherStatusSelected
                      ? ORDER_STATUS_META[statusFilter as OrderStatus].shortLabel
                      : 'อื่น ๆ'}
                  </span>
                  <span
                    className={`shrink-0 text-[11px] tabular-nums ${
                      isOtherStatusSelected ? 'text-white/85' : 'text-[#8C8681]'
                    }`}
                  >
                    {isOtherStatusSelected
                      ? scopedStatusCounts[statusFilter] ?? 0
                      : scopedStatusCounts.OTHER ?? 0}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" />
                </button>
              </div>

              {/* Vivid 1-Tap Pill whenever any orders are waiting for payment */}
              {(scopedStatusCounts.PENDING_PAYMENT ?? 0) > 0 &&
                statusFilter !== 'PENDING_PAYMENT' && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setStatusFilter('PENDING_PAYMENT')}
                      className="inline-flex min-h-[36px] items-center gap-2 rounded-full bg-[#FF5500] px-3.5 py-1 text-xs font-bold text-white shadow-[0_3px_12px_rgba(255,85,0,0.34)] transition hover:bg-[#E54C00] active:scale-[0.97]"
                    >
                      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                      <span>รอโอนเงิน {scopedStatusCounts.PENDING_PAYMENT} ออเดอร์ · แตะเพื่อดู</span>
                    </button>
                  </div>
                )}

              {/* Active Filters Summary Bar (only shown when channel/product/sort applied) */}
              {activeFilterCount > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1">
                  {channelFilter !== 'ALL' && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#EAE8E5] bg-[#FAF9F7] px-2.5 py-1 text-xs font-medium text-[#302D2B]">
                      ช่องทาง: {channelFilter}
                      <button
                        type="button"
                        onClick={() => setChannelFilter('ALL')}
                        aria-label="ลบตัวกรองช่องทาง"
                        className="ml-0.5 text-[#78726D] hover:text-[#302D2B]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                  {productFilter !== 'ALL' && (
                    <span className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-[#EAE8E5] bg-[#FAF9F7] px-2.5 py-1 text-xs font-medium text-[#302D2B]">
                      <span className="truncate">
                        สินค้า: {getShortProductName(products.find((p) => p.id === productFilter)?.name)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setProductFilter('ALL')}
                        aria-label="ลบตัวกรองสินค้า"
                        className="ml-0.5 shrink-0 text-[#78726D] hover:text-[#302D2B]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                  {sortBy !== 'newest' && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#EAE8E5] bg-[#FAF9F7] px-2.5 py-1 text-xs font-medium text-[#302D2B]">
                      เรียง: {ORDER_SORT_OPTIONS.find((s) => s.value === sortBy)?.label}
                      <button
                        type="button"
                        onClick={() => setSortBy('newest')}
                        aria-label="รีเซ็ตลำดับการแสดงผล"
                        className="ml-0.5 text-[#78726D] hover:text-[#302D2B]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-2 py-1 text-xs font-semibold text-[#C65137] hover:underline"
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* =================================================================
              4. ORDER LIST (Mobile Clean White Rows + Desktop Clean Table)
             ================================================================= */}
          {loadingOrders && orders.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-[#78726D]">
              <Loader2 className="h-5 w-5 animate-spin text-[#C65137]" />
              กำลังโหลดรายการออเดอร์...
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <p className="text-base font-semibold text-[#302D2B]">
                ไม่พบออเดอร์ที่ตรงกับเงื่อนไข
              </p>
              <p className="mt-1 text-sm text-[#78726D]">
                {hasAnyFilterOrSearch
                  ? 'ลองล้างคำค้นหาหรือตัวกรองเพื่อดูออเดอร์ทั้งหมด'
                  : 'ยังไม่มีออเดอร์ในระบบ กด “+ สร้างออเดอร์” เพื่อเริ่มต้น'}
              </p>
              {hasAnyFilterOrSearch && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#EAE8E5] bg-white px-5 text-sm font-semibold text-[#C65137] transition hover:bg-[#FDF6F4]"
                >
                  กลับไปดูทั้งหมด
                </button>
              )}
            </div>
          ) : (
            <>
              {/* MOBILE & TABLET LIST (< lg): Pure white, hairline #EAE8E5 dividers, full-row tappable */}
              <div className="divide-y divide-[#EAE8E5] bg-white lg:hidden">
                {filteredOrders.map((order) => {
                  const progress = formatPhotoProgress(order);
                  const shortProduct = getShortProductName(order.products?.name);
                  const channelLabel = normalizeChannel(order.channel);
                  const isPendingPayment = order.status === 'PENDING_PAYMENT';
                  const isCod = order.field_values?._econ_payment_method === 'COD';
                  const codRecordedTotal = isCod
                    ? parseInt(order.field_values?._econ_total ?? '', 10) || 0
                    : 0;
                  const isPressing = pressingOrderId === order.id;
                  const rowLinkPath = order.upload_link_path || cachedLinks[order.order_code];
                  const isRowCopied = copiedRowCode === order.order_code;

                  return (
                    <SwipeableOrderRow
                      key={order.id}
                      isOpen={swipedRowId === order.id}
                      onOpenChange={(open) => setSwipedRowId(open ? order.id : null)}
                      hasLink={Boolean(rowLinkPath)}
                      isCopied={isRowCopied}
                      isLongPressing={isPressing}
                      onLongPressStart={(e) => startRowLongPress(order, e)}
                      onLongPressMove={moveRowLongPress}
                      onLongPressCancel={cancelRowLongPress}
                      onTapRow={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        setSelectedOrderCode(order.order_code);
                      }}
                      onCopyLink={() => {
                        void handleCopyRowLink(order);
                        setEditToast(
                          `คัดลอกข้อความพร้อมลิงก์ของ ${order.customer_name || order.order_code} แล้ว วางส่งในแชทได้เลย`,
                        );
                        window.setTimeout(() => {
                          setSwipedRowId((cur) => (cur === order.id ? null : cur));
                        }, 650);
                        window.setTimeout(() => setEditToast(null), 3500);
                      }}
                      onEdit={() => setEditingOrder(order)}
                      rowClassName={`${
                        isPressing
                          ? 'scale-[0.985] bg-[#FDF6F4]'
                          : isPendingPayment
                            ? 'border-l-4 border-l-[#FF5500] bg-[#FFF7F2] hover:bg-[#FFEEE4] active:bg-[#FFE5D6]'
                            : 'bg-white hover:bg-[#FAF9F7] active:bg-[#F3F1EE]'
                      } ${compactView ? 'min-h-[60px] py-3' : 'min-h-[82px] py-3.5'}`}
                    >
                      {/* Left: Symbolic Product Icon (48px, hidden in compact view & ultra-narrow <350px) */}
                      {!compactView && (
                        <ProductSymbolIcon
                          slug={order.products?.slug}
                          layoutType={order.products?.layout_type}
                          name={order.products?.name}
                          className="hidden h-12 w-12 min-[350px]:flex"
                        />
                      )}

                      {/* Center: Customer Name + Short Product + Real Order Code · Channel · Date */}
                      <div className="min-w-0 flex-1">
                        {/* Line 1: Bold customer name 16px, truncated cleanly */}
                        <p className="truncate text-[16px] font-bold leading-snug text-[#302D2B]">
                          {order.customer_name || 'ไม่ระบุชื่อลูกค้า'}
                        </p>

                        {/* Line 2: Short product name (+ bundle count badge if 2+ items) */}
                        <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                          <p className="truncate text-[13.5px] font-medium leading-snug text-[#5A544F]">
                            {shortProduct}
                          </p>
                          {(order.bundle_items?.length ?? 0) >= 2 && (
                            <span className="shrink-0 rounded-full bg-[#FDF6F4] px-2 py-0.5 text-[10.5px] font-bold text-[#C65137] ring-1 ring-[#C65137]/25">
                              +{order.bundle_items!.length - 1} ชิ้น
                            </span>
                          )}
                        </div>

                        {/* Line 3: Order code · Channel · Payment · Date (hidden in compact view; date hides first on narrow <390px) */}
                        {!compactView && (
                          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[12.5px] leading-tight text-[#78726D]">
                            <span className="truncate font-mono">{order.order_code}</span>
                            <span className="shrink-0 text-[#CFCBC6]">·</span>
                            <span className="shrink-0 font-medium">{channelLabel}</span>
                            <span
                              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                isCod
                                  ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#F59E0B]/35'
                                  : 'bg-[#EFF6FF] text-[#1D4ED8]'
                              }`}
                            >
                              {isCod
                                ? codRecordedTotal > 0
                                  ? `ปลายทาง ฿${codRecordedTotal.toLocaleString('th-TH')}`
                                  : 'ปลายทาง'
                                : 'โอน'}
                            </span>
                            <span className="hidden shrink-0 text-[#CFCBC6] min-[410px]:inline">
                              ·
                            </span>
                            <span className="hidden shrink-0 whitespace-nowrap min-[410px]:inline">
                              {formatThaiDate(order.created_at)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Right: Clickable Status Badge (1-tap change) + Photo Count */}
                      <div className="flex shrink-0 flex-col items-end justify-center gap-1.5 pl-1">
                        <button
                          type="button"
                          disabled={updatingStatusCode === order.order_code}
                          onTouchStart={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            openQuickStatusPicker(order, e.currentTarget);
                          }}
                          title="แตะเพื่อเปลี่ยนสถานะ"
                          aria-label={`เปลี่ยนสถานะ ${order.order_code}`}
                          className="inline-flex items-center gap-0.5 rounded-full transition hover:brightness-95 active:scale-95 disabled:opacity-60"
                        >
                          {updatingStatusCode === order.order_code ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F3F0] px-2.5 py-1 text-[11px] font-semibold text-[#5A544F]">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              อัปเดต...
                            </span>
                          ) : (
                            <StatusBadge status={order.status} compact />
                          )}
                        </button>
                        <div className="flex items-center gap-1.5">
                          {compactView && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                isCod
                                  ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#F59E0B]/35'
                                  : 'bg-[#EFF6FF] text-[#1D4ED8]'
                              }`}
                            >
                              {isCod
                                ? codRecordedTotal > 0
                                  ? `ปลายทาง ฿${codRecordedTotal.toLocaleString('th-TH')}`
                                  : 'ปลายทาง'
                                : 'โอน'}
                            </span>
                          )}
                          <span
                            className={`text-xs font-semibold tabular-nums ${
                              progress.isComplete ? 'text-[#146145]' : 'text-[#78726D]'
                            }`}
                          >
                            {progress.text}
                          </span>
                        </div>
                      </div>
                    </SwipeableOrderRow>
                  );
                })}
              </div>

              {/* Mobile Compact Mode Toggle + Swipe/Long-Press Tip at bottom of list */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE8E5] bg-[#FAF9F7] px-4 py-3 text-xs text-[#78726D] lg:hidden">
                <div>
                  <span>แสดง {filteredOrders.length} ออเดอร์</span>
                  <span className="ml-1.5 text-[11px] text-[#9A938D]">
                    · ปัดซ้ายส่งลิงก์/แก้ไข
                  </span>
                </div>
                <button
                  type="button"
                  onClick={toggleCompactView}
                  className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#302D2B] hover:text-[#C65137]"
                >
                  {compactView ? (
                    <>
                      <LayoutList className="h-3.5 w-3.5" />
                      กลับเป็นมุมมองปกติ
                    </>
                  ) : (
                    <>
                      <Rows3 className="h-3.5 w-3.5" />
                      สลับเป็นมุมมองแบบย่อ
                    </>
                  )}
                </button>
              </div>

              {/* DESKTOP TABLE (lg+): ลูกค้า / สินค้า / รูปที่ได้รับ / สถานะ / วันที่เปิดงาน + Actions */}
              <div className="hidden px-6 pt-3 lg:block">
                <div className="overflow-visible rounded-2xl border border-[#EAE8E5] bg-white">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#EAE8E5] bg-[#FAF9F7] text-xs font-semibold text-[#78726D]">
                      <tr>
                        <th className="px-4 py-3.5">ลูกค้า</th>
                        <th className="px-4 py-3.5">สินค้า</th>
                        <th className="px-4 py-3.5">รูปที่ได้รับ</th>
                        <th className="px-4 py-3.5">สถานะ</th>
                        <th className="px-4 py-3.5">วันที่เปิดงาน</th>
                        <th className="px-4 py-3.5 text-right">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EAE8E5]">
                      {filteredOrders.map((order) => {
                        const progress = formatPhotoProgress(order);
                        const rowLinkPath = order.upload_link_path || cachedLinks[order.order_code];
                        const isRowCopied = copiedRowCode === order.order_code;
                        const isExporting = exportingCode === order.order_code;
                        const menuOpen = desktopRowMenuId === order.id;
                        const isPendingPayment = order.status === 'PENDING_PAYMENT';
                        const isCod = order.field_values?._econ_payment_method === 'COD';
                        const codRecordedTotal = isCod
                          ? parseInt(order.field_values?._econ_total ?? '', 10) || 0
                          : 0;

                        return (
                          <tr
                            key={order.id}
                            onClick={() => setSelectedOrderCode(order.order_code)}
                            className={`cursor-pointer transition-colors ${
                              isPendingPayment
                                ? 'bg-[#FFF7F2] hover:bg-[#FFEEE4]'
                                : 'hover:bg-[#FAF9F7]'
                            }`}
                          >
                            {/* ลูกค้า */}
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-3">
                                <ProductSymbolIcon
                                  slug={order.products?.slug}
                                  layoutType={order.products?.layout_type}
                                  name={order.products?.name}
                                  className="h-11 w-11"
                                />
                                <div className="min-w-0">
                                  <p className="max-w-[220px] truncate text-[15px] font-bold text-[#302D2B]">
                                    {order.customer_name || 'ไม่ระบุชื่อลูกค้า'}
                                  </p>
                                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#78726D]">
                                    <span className="font-mono">{order.order_code}</span>
                                    <span>·</span>
                                    <span className="font-semibold">
                                      {normalizeChannel(order.channel)}
                                    </span>
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                                        isCod
                                          ? 'bg-[#FEF3C7] text-[#92400E] ring-1 ring-[#F59E0B]/35'
                                          : 'bg-[#EFF6FF] text-[#1D4ED8]'
                                      }`}
                                    >
                                      {isCod
                                        ? codRecordedTotal > 0
                                          ? `ปลายทาง ฿${codRecordedTotal.toLocaleString('th-TH')}`
                                          : 'ปลายทาง'
                                        : 'โอนเงิน'}
                                    </span>
                                  </p>
                                </div>
                              </div>
                            </td>

                            {/* สินค้า */}
                            <td className="px-4 py-3.5">
                              <div className="flex items-center gap-1.5">
                                <p className="max-w-[200px] truncate font-medium text-[#302D2B]">
                                  {getShortProductName(order.products?.name)}
                                </p>
                                {(order.bundle_items?.length ?? 0) >= 2 && (
                                  <span className="shrink-0 rounded-full bg-[#FDF6F4] px-2 py-0.5 text-[11px] font-bold text-[#C65137] ring-1 ring-[#C65137]/25">
                                    รวม {order.bundle_items!.length} ชิ้น
                                  </span>
                                )}
                              </div>
                              {(order.bundle_items?.length ?? 0) >= 2 ? (
                                <p className="mt-0.5 max-w-[240px] truncate text-xs text-[#78726D]">
                                  {order.bundle_items!
                                    .slice(1)
                                    .map((b) => `+ ${b.item_label || getShortProductName(b.product_name)}`)
                                    .join(' · ')}
                                </p>
                              ) : (
                                Object.entries(order.selected_variant ?? {}).filter(
                                  ([k]) => !k.startsWith('_'),
                                ).length > 0 && (
                                  <p className="mt-0.5 max-w-[220px] truncate text-xs text-[#78726D]">
                                    {Object.entries(order.selected_variant ?? {})
                                      .filter(([k]) => !k.startsWith('_'))
                                      .map(([, v]) => v)
                                      .join(' · ')}
                                  </p>
                                )
                              )}
                            </td>

                            {/* รูปที่ได้รับ */}
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                                  progress.isComplete
                                    ? 'bg-[#E5F6ED] text-[#146145]'
                                    : 'bg-[#F5F3F0] text-[#5A544F]'
                                }`}
                              >
                                {progress.text}
                              </span>
                            </td>

                            {/* สถานะ (คลิกเปลี่ยนได้ทันทีจากตาราง) */}
                            <td
                              className="px-4 py-3.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                disabled={updatingStatusCode === order.order_code}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openQuickStatusPicker(order, e.currentTarget);
                                }}
                                title="คลิกเพื่อเปลี่ยนสถานะ"
                                aria-label={`เปลี่ยนสถานะออเดอร์ ${order.order_code}`}
                                className="group inline-flex items-center gap-1 rounded-full pr-1 transition hover:ring-2 hover:ring-[#C65137]/25 active:scale-95 disabled:opacity-60"
                              >
                                {updatingStatusCode === order.order_code ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F3F0] px-2.5 py-1 text-xs font-semibold text-[#5A544F]">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C65137]" />
                                    กำลังบันทึก...
                                  </span>
                                ) : (
                                  <>
                                    <StatusBadge status={order.status} compact />
                                    <ChevronDown className="h-3.5 w-3.5 text-[#8C8681] opacity-60 transition group-hover:opacity-100" />
                                  </>
                                )}
                              </button>
                            </td>

                            {/* วันที่เปิดงาน */}
                            <td className="px-4 py-3.5 text-xs text-[#5A544F] tabular-nums">
                              <div>{formatThaiDate(order.created_at)}</div>
                              {order.submitted_at && (
                                <div className="mt-0.5 text-[11px] font-medium text-[#146145]">
                                  ส่งรูป {formatThaiDate(order.submitted_at)}
                                </div>
                              )}
                            </td>

                            {/* ทางลัดคัดลอกลิงก์ + เมนูจัดการ */}
                            <td
                              className="px-4 py-3.5 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={!rowLinkPath}
                                  onClick={() => void handleCopyRowLink(order)}
                                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${
                                    isRowCopied
                                      ? 'border-[#C5E9D6] bg-[#E5F6ED] text-[#146145]'
                                      : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:border-[#C65137]/50 hover:text-[#C65137]'
                                  }`}
                                >
                                  {isRowCopied ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" />
                                      คัดลอกแล้ว
                                    </>
                                  ) : (
                                    <>
                                      <Link2 className="h-3.5 w-3.5" />
                                      คัดลอกลิงก์
                                    </>
                                  )}
                                </button>

                                <div className="relative">
                                  <button
                                    type="button"
                                    aria-label={`เมนูจัดการออเดอร์ ${order.order_code}`}
                                    onClick={() =>
                                      setDesktopRowMenuId((cur) =>
                                        cur === order.id ? null : order.id,
                                      )
                                    }
                                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[#EAE8E5] bg-white text-[#5A544F] transition hover:bg-[#F5F3F0] hover:text-[#302D2B]"
                                  >
                                    <MoreHorizontal className="h-4 w-4" />
                                  </button>

                                  {menuOpen && (
                                    <div className="absolute right-0 top-full z-40 mt-1.5 w-48 overflow-hidden rounded-xl border border-[#EAE8E5] bg-white p-1.5 text-left shadow-xl">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDesktopRowMenuId(null);
                                          setSelectedOrderCode(order.order_code);
                                        }}
                                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-semibold text-[#302D2B] hover:bg-[#F7F6F4]"
                                      >
                                        <Eye className="h-3.5 w-3.5 text-[#78726D]" />
                                        เปิดรายละเอียด
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDesktopRowMenuId(null);
                                          setEditingOrder(order);
                                        }}
                                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-semibold text-[#C65137] hover:bg-[#FDF6F4]"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                        แก้ไขออเดอร์ / เปลี่ยนสินค้า
                                      </button>
                                      <button
                                        type="button"
                                        disabled={order.upload_count === 0 || Boolean(exportingCode)}
                                        onClick={() => {
                                          setDesktopRowMenuId(null);
                                          void handleExportZip(order.order_code);
                                        }}
                                        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-semibold text-[#302D2B] hover:bg-[#F7F6F4] disabled:opacity-40"
                                      >
                                        {isExporting ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C65137]" />
                                        ) : (
                                          <Download className="h-3.5 w-3.5 text-[#78726D]" />
                                        )}
                                        ดาวน์โหลด ZIP ({order.upload_count})
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </main>
      )}

      {/* =====================================================================
          5. MOBILE BOTTOM NAVIGATION BAR (ออเดอร์ / สรุปยอด / สถิติ / สินค้า / ลายน้ำ)
             With safe-area inset bottom padding
         ===================================================================== */}
      <nav
        aria-label="แถบนำทางด้านล่าง"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#EAE8E5] bg-white/95 backdrop-blur-md pb-[max(0.35rem,env(safe-area-inset-bottom))] md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('orders');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-semibold transition ${
              activeTab === 'orders' ? 'text-[#C65137]' : 'text-[#78726D]'
            }`}
          >
            <span className="relative">
              <ClipboardList className="h-5 w-5" />
              {storeSubmittedCount > 0 && (
                <span className="absolute -right-2 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C65137] px-1 text-[9px] font-bold text-white">
                  {storeSubmittedCount > 99 ? '99+' : storeSubmittedCount}
                </span>
              )}
            </span>
            <span>ออเดอร์</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('bill');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-semibold transition ${
              activeTab === 'bill' ? 'text-[#C65137]' : 'text-[#78726D]'
            }`}
          >
            <Receipt className="h-5 w-5" />
            <span>สรุปยอด</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('stats');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-semibold transition ${
              activeTab === 'stats' ? 'text-[#C65137]' : 'text-[#78726D]'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            <span>สถิติ</span>
          </button>

          <button
            type="button"
            onClick={() => setShowVariantsModal(true)}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-semibold transition ${
              showVariantsModal ? 'text-[#C65137]' : 'text-[#78726D]'
            }`}
          >
            <Package className="h-5 w-5" />
            <span>สินค้า</span>
          </button>

          <button
            type="button"
            onClick={() => setShowWatermarkModal(true)}
            className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-semibold transition ${
              showWatermarkModal ? 'text-[#C65137]' : 'text-[#78726D]'
            }`}
          >
            <Stamp className="h-5 w-5" />
            <span>ลายน้ำ</span>
          </button>
        </div>
      </nav>

      {/* =====================================================================
          QUICK INLINE STATUS PICKER (1-Click Change directly from Order Row)
         ===================================================================== */}
      {quickStatusTarget && (
        <div
          className={`fixed inset-0 z-50 ${
            quickStatusTarget.anchor
              ? 'bg-transparent'
              : 'flex items-end justify-center bg-[#302D2B]/40 backdrop-blur-[2px] sm:items-center sm:p-4'
          }`}
          onClick={() => setQuickStatusTarget(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`เปลี่ยนสถานะ ${quickStatusTarget.order.order_code}`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={
              quickStatusTarget.anchor
                ? quickStatusTarget.anchor.openUp
                  ? {
                      position: 'fixed',
                      left: `${quickStatusTarget.anchor.left}px`,
                      bottom: `${window.innerHeight - quickStatusTarget.anchor.top + 6}px`,
                      width: '224px',
                    }
                  : {
                      position: 'fixed',
                      left: `${quickStatusTarget.anchor.left}px`,
                      top: `${quickStatusTarget.anchor.bottom + 6}px`,
                      width: '224px',
                    }
                : undefined
            }
            className={
              quickStatusTarget.anchor
                ? 'overflow-hidden rounded-2xl border border-[#EAE8E5] bg-white shadow-2xl'
                : 'w-full max-w-md overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl'
            }
          >
            {!quickStatusTarget.anchor && (
              <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
                <div className="h-1 w-10 rounded-full bg-[#DEDBD7]" />
              </div>
            )}
            <div
              className={`flex items-center justify-between border-b border-[#EAE8E5] ${
                quickStatusTarget.anchor ? 'px-3 py-2' : 'px-5 py-3.5'
              }`}
            >
              <div className="min-w-0">
                <p
                  className={`truncate font-bold text-[#302D2B] ${
                    quickStatusTarget.anchor ? 'text-xs' : 'text-sm'
                  }`}
                >
                  เปลี่ยนสถานะ · {quickStatusTarget.order.customer_name || quickStatusTarget.order.order_code}
                </p>
                {!quickStatusTarget.anchor && (
                  <p className="font-mono text-[11px] text-[#78726D]">
                    {quickStatusTarget.order.order_code}
                  </p>
                )}
              </div>
              {!quickStatusTarget.anchor && (
                <button
                  type="button"
                  onClick={() => setQuickStatusTarget(null)}
                  aria-label="ปิด"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#78726D] hover:bg-[#F5F3F0]"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
            <div
              className={`max-h-[65dvh] divide-y divide-[#F0EDE8] overflow-y-auto ${
                quickStatusTarget.anchor
                  ? 'p-1.5'
                  : 'px-2 py-2 pb-[max(1rem,env(safe-area-inset-bottom))]'
              }`}
            >
              {ALL_ORDER_STATUSES.map((st) => {
                const isCurrent = quickStatusTarget.order.status === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => void handleQuickPickStatus(quickStatusTarget.order, st)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl text-left transition ${
                      quickStatusTarget.anchor ? 'min-h-[36px] px-2 py-1.5' : 'min-h-[46px] px-3 py-2'
                    } ${isCurrent ? 'bg-[#FDF6F4]' : 'hover:bg-[#FAF9F7]'}`}
                  >
                    <StatusBadge status={st} compact />
                    {isCurrent && <Check className="h-4 w-4 shrink-0 text-[#C65137]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          OTHER STATUS PICKER SHEET ("อื่น ๆ" Tab)
         ===================================================================== */}
      {showOtherStatusPicker && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setShowOtherStatusPicker(false)}
          role="dialog"
          aria-modal="true"
          aria-label="เลือกสถานะอื่น ๆ"
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
              <div className="h-1 w-10 rounded-full bg-[#DEDBD7]" />
            </div>
            <div className="flex items-center justify-between border-b border-[#EAE8E5] px-5 py-3.5">
              <h2 className="text-base font-bold text-[#302D2B]">สถานะอื่น ๆ</h2>
              <button
                type="button"
                onClick={() => setShowOtherStatusPicker(false)}
                aria-label="ปิด"
                className="flex h-11 w-11 items-center justify-center rounded-full text-[#78726D] hover:bg-[#F5F3F0]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="divide-y divide-[#EAE8E5] px-2 py-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {OTHER_STATUSES.map((st) => {
                const active = statusFilter === st;
                const count = scopedStatusCounts[st] ?? 0;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st);
                      setShowOtherStatusPicker(false);
                    }}
                    className={`flex min-h-[48px] w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition ${
                      active ? 'bg-[#FDF6F4]' : 'hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <StatusBadge status={st} compact />
                      <span className="text-sm font-medium text-[#302D2B]">
                        {ORDER_STATUS_META[st].label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#78726D] tabular-nums">
                        {count}
                      </span>
                      {active && <Check className="h-4 w-4 text-[#C65137]" />}
                    </div>
                  </button>
                );
              })}
              {isOtherStatusSelected && (
                <div className="pt-2 px-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('ALL');
                      setShowOtherStatusPicker(false);
                    }}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-full border border-[#EAE8E5] text-sm font-semibold text-[#5A544F] hover:bg-[#F7F6F4]"
                  >
                    กลับไปดูทั้งหมด
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          FILTER SHEET (Status + Channel + Product + Sort)
         ===================================================================== */}
      {showFilterSheet && (
        <AdminOrdersFilterSheet
          statusFilter={statusFilter}
          channelFilter={channelFilter}
          productFilter={productFilter}
          sortBy={sortBy}
          products={products}
          statusCounts={scopedStatusCounts}
          totalMatchingCount={filteredOrders.length}
          onChangeStatus={setStatusFilter}
          onChangeChannel={setChannelFilter}
          onChangeProduct={setProductFilter}
          onChangeSort={setSortBy}
          onResetAll={resetAllFilters}
          onClose={() => setShowFilterSheet(false)}
        />
      )}

      {/* =====================================================================
          ORDER DETAIL BOTTOM SHEET / RIGHT DRAWER
         ===================================================================== */}
      {selectedOrderCode && session?.access_token && (
        <AdminOrderDetailDrawer
          jwt={session.access_token}
          orderCode={selectedOrderCode}
          uploadLinkPath={
            selectedOrderItem?.upload_link_path || cachedLinks[selectedOrderCode] || null
          }
          exporting={exportingCode === selectedOrderCode}
          exportProgress={exportProgress}
          updatingStatus={updatingStatusCode === selectedOrderCode}
          onClose={() => setSelectedOrderCode(null)}
          onCopyUploadLink={
            selectedOrderItem
              ? () => handleCopyRowLink(selectedOrderItem)
              : undefined
          }
          onStatusChange={handleStatusChange}
          onExportZip={handleExportZip}
          onRequestEdit={
            selectedOrderItem
              ? () => {
                  setEditingOrder(selectedOrderItem);
                  setSelectedOrderCode(null);
                }
              : undefined
          }
          onEconomicsUpdated={(updatedCode, mergedFv) => {
            setOrders((prev) =>
              prev.map((o) =>
                o.order_code === updatedCode
                  ? { ...o, field_values: { ...(o.field_values ?? {}), ...mergedFv } }
                  : o,
              ),
            );
          }}
          onUploadsChanged={(updatedCode, nextCount) => {
            setOrders((prev) =>
              prev.map((o) =>
                o.order_code === updatedCode ? { ...o, upload_count: nextCount } : o,
              ),
            );
          }}
          onDeleted={(deletedCode, mode) => {
            if (mode === 'full') {
              const target = orders.find((o) => o.order_code === deletedCode);
              if (target?.status === 'SUBMITTED') {
                setStoreSubmittedCount((c) => Math.max(0, c - 1));
              }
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

      {/* Edit Order Modal (Long-press on Mobile or Edit button) */}
      {editingOrder && session?.access_token && (
        <AdminEditOrderModal
          jwt={session.access_token}
          order={editingOrder}
          products={products}
          onClose={() => setEditingOrder(null)}
          onSaved={async (updatedCode) => {
            await loadDashboardData();
            setEditToast(`บันทึกการแก้ไขออเดอร์ ${updatedCode} แล้ว (ลิงก์เดิมใช้ต่อได้ทันที)`);
            window.setTimeout(() => setEditToast(null), 4500);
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
            setCreateItems((prev) =>
              prev.length === 0
                ? [makeCreateItemDraft(createdProduct.id)]
                : prev.map((it, i) => (i === 0 ? { ...it, productId: createdProduct.id } : it)),
            );
          }}
        />
      )}

      {/* Create Order Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#302D2B]/40 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#302D2B]">สร้างออเดอร์ใหม่</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-[#78726D] hover:bg-[#F5F3F0]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="space-y-4">
              {/* Items Builder (supports 1 item OR 2+ items in 1 link) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#302D2B]">
                    รายการชิ้นงานในออเดอร์ (รวม {totalCreatePieces} ชิ้น)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateModal(false);
                      setShowVariantsModal(true);
                    }}
                    className="text-xs font-semibold text-[#C65137] hover:underline"
                  >
                    + เพิ่มสินค้า / แก้ราคา
                  </button>
                </div>

                {createItems.map((item, idx) => {
                  const itemProduct = products.find((p) => p.id === item.productId) ?? null;
                  const isUnlim = isUnlimitedPairProduct(itemProduct);

                  return (
                    <div
                      key={item.id}
                      className={`space-y-3 rounded-2xl border p-3.5 ${
                        createItems.length > 1
                          ? 'border-[#E6DDD6] bg-[#FAF9F7]'
                          : 'border-[#EAE8E5] bg-white'
                      }`}
                    >
                      {createItems.length > 1 && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-[#302D2B] px-2.5 py-0.5 text-[11px] font-bold text-white">
                            ชิ้นที่ {idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            {!isUnlim && (
                              <button
                                type="button"
                                onClick={() => handleDuplicateCreateItem(item)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#EAE8E5] bg-white px-2.5 text-[11px] font-semibold text-[#302D2B] hover:border-[#C65137]/50 hover:text-[#C65137]"
                              >
                                <Plus className="h-3 w-3" />
                                ซ้ำอีกชิ้น
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveCreateItem(item.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              ลบ
                            </button>
                          </div>
                        </div>
                      )}

                      <WarmSelect
                        value={item.productId}
                        onChange={(val) =>
                          updateCreateItem(item.id, (cur) => ({
                            ...cur,
                            productId: val,
                            selectedVariant: {},
                            preselectVariants: false,
                          }))
                        }
                        title={`เลือกสินค้าชิ้นที่ ${idx + 1}`}
                        placeholder="เลือกสินค้า..."
                        options={products.map((p) => ({
                          value: p.id,
                          label: p.name,
                          badge: `฿${resolveProductBasePrice(p).toLocaleString('th-TH')}`,
                        }))}
                      />

                      {!isUnlim && (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE8E5] bg-[#FAF9F7] px-3 py-2">
                          <div>
                            <span className="text-xs font-bold text-[#302D2B]">จำนวน (ชิ้น)</span>
                            <p className="text-[10.5px] text-[#78726D]">
                              1 ชิ้น = 1 ชุดรูป · ลูกค้าเพิ่มเองข้างในได้อีก
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="ลดจำนวน"
                              disabled={(item.quantity || 1) <= 1}
                              onClick={() =>
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  quantity: Math.max(1, (cur.quantity || 1) - 1),
                                }))
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#EAE8E5] bg-white text-[#302D2B] transition hover:border-[#C65137] active:scale-95 disabled:opacity-35"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              aria-label="จำนวนชิ้น"
                              value={item.quantity === 0 ? '' : String(item.quantity)}
                              onChange={(e) => {
                                const d = e.target.value.replace(/\D/g, '');
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  quantity: d ? Math.min(20, parseInt(d, 10)) : 0,
                                }));
                              }}
                              onBlur={() =>
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  quantity: Math.max(1, Math.min(20, cur.quantity || 1)),
                                }))
                              }
                              className="input-minimal h-9 w-12 bg-white py-1 text-center text-sm font-bold tabular-nums"
                            />
                            <button
                              type="button"
                              aria-label="เพิ่มจำนวน"
                              disabled={(item.quantity || 1) >= 20}
                              onClick={() =>
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  quantity: Math.min(20, (cur.quantity || 1) + 1),
                                }))
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#C65137]/40 bg-[#FDF6F4] text-[#C65137] transition hover:bg-[#C65137] hover:text-white active:scale-95 disabled:opacity-35"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}

                      {createItems.length > 1 && (
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">
                            ป้ายกำกับชิ้นงาน (ไม่บังคับ)
                          </label>
                          <input
                            type="text"
                            value={item.itemLabel}
                            onChange={(e) =>
                              updateCreateItem(item.id, (cur) => ({
                                ...cur,
                                itemLabel: e.target.value,
                              }))
                            }
                            placeholder="เช่น น้องคนโต / ของขวัญวันแม่ / สีขาว"
                            className="input-minimal bg-white py-2 text-xs"
                          />
                        </div>
                      )}

                      {/* Initial Frame Count Picker (4×6 unlimited pairs) */}
                      {isUnlim && (
                        <div className="rounded-xl border border-[#C65137]/30 bg-[#FDF6F4] p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-[#302D2B]">
                                จำนวนกรอบตั้งต้นที่ลูกค้าสั่ง
                              </p>
                              <p className="text-[11px] text-[#78726D]">
                                ลูกค้าเพิ่ม/ลดจำนวนกรอบเองได้ภายหลัง
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-[#C65137] shadow-sm tabular-nums">
                              ฿
                              {calculateFrame4x6Summary(
                                item.initialFrameCount,
                                itemProduct,
                              ).promoPrice.toLocaleString('th-TH')}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {[2, 4, 6, 8, 10, 12, 20].map((cnt) => {
                              const active = item.initialFrameCount === cnt;
                              const price = calculateFrame4x6Summary(cnt, itemProduct).promoPrice;
                              return (
                                <button
                                  key={cnt}
                                  type="button"
                                  onClick={() =>
                                    updateCreateItem(item.id, (cur) => ({
                                      ...cur,
                                      initialFrameCount: cnt,
                                    }))
                                  }
                                  className={`min-h-[34px] rounded-full border px-2.5 text-[11px] font-semibold transition active:scale-95 ${
                                    active
                                      ? 'border-[#C65137] bg-[#C65137] text-white'
                                      : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:border-[#C65137]/60'
                                  }`}
                                >
                                  {cnt} กรอบ (฿{price.toLocaleString('th-TH')})
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex items-center gap-2">
                            <label className="text-[11px] font-medium text-[#78726D]">
                              ระบุจำนวนกรอบเอง (เป็นคู่):
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={item.initialFrameCount === 0 ? '' : String(item.initialFrameCount)}
                              onChange={(e) => {
                                const digits = e.target.value.replace(/\D/g, '');
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  initialFrameCount: digits ? parseInt(digits, 10) : 0,
                                }));
                              }}
                              onBlur={() => {
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  initialFrameCount: Math.min(
                                    500,
                                    Math.max(2, Math.ceil((cur.initialFrameCount || 2) / 2) * 2),
                                  ),
                                }));
                              }}
                              className="input-minimal w-20 bg-white py-1 text-center text-xs font-semibold tabular-nums"
                            />
                            <span className="text-[11px] text-[#78726D]">กรอบ</span>
                          </div>
                        </div>
                      )}

                      {/* Optional Pre-select Variants per item */}
                      {itemProduct && (itemProduct.variants ?? []).length > 0 && (
                        <div className="rounded-xl border border-[#EAE8E5] bg-white p-3">
                          <label className="flex cursor-pointer items-start gap-2">
                            <input
                              type="checkbox"
                              checked={item.preselectVariants}
                              onChange={(e) =>
                                updateCreateItem(item.id, (cur) => ({
                                  ...cur,
                                  preselectVariants: e.target.checked,
                                }))
                              }
                              className="mt-0.5 h-4 w-4 rounded border-[#EAE8E5] accent-[#C65137]"
                            />
                            <div>
                              <p className="text-xs font-semibold text-[#302D2B]">
                                เลือกตัวเลือกกรอบล่วงหน้า (ตามที่ตกลงในแชท)
                              </p>
                              <p className="text-[11px] text-[#78726D]">
                                หัวข้อที่ไม่กดเลือก ลูกค้าจะเป็นคนเลือกเอง
                              </p>
                            </div>
                          </label>

                          {item.preselectVariants && (
                            <div className="mt-3 space-y-2.5 border-t border-[#EAE8E5] pt-3">
                              {itemProduct.variants.map((variant) => {
                                const chosenValue = item.selectedVariant[variant.key] ?? '';
                                return (
                                  <div key={variant.key}>
                                    <div className="mb-1 flex items-center justify-between gap-2">
                                      <label className="text-[11px] font-semibold text-[#302D2B]">
                                        {variant.label}
                                      </label>
                                      <span
                                        className={`text-[10px] font-medium ${
                                          chosenValue ? 'text-[#146145]' : 'text-[#78726D]'
                                        }`}
                                      >
                                        {chosenValue ? 'แอดมินเลือกให้แล้ว' : 'ลูกค้าเลือกเอง'}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateCreateItem(item.id, (cur) => {
                                            const next = { ...cur.selectedVariant };
                                            delete next[variant.key];
                                            return { ...cur, selectedVariant: next };
                                          })
                                        }
                                        className={`min-h-[34px] rounded-full border px-2.5 text-[11px] font-medium transition ${
                                          !chosenValue
                                            ? 'border-[#302D2B] bg-[#302D2B] text-white'
                                            : 'border-[#EAE8E5] bg-white text-[#78726D]'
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
                                              updateCreateItem(item.id, (cur) => {
                                                const next = { ...cur.selectedVariant };
                                                if (next[variant.key] === opt.value) {
                                                  delete next[variant.key];
                                                } else {
                                                  next[variant.key] = opt.value;
                                                }
                                                return { ...cur, selectedVariant: next };
                                              })
                                            }
                                            className={`min-h-[34px] rounded-full border px-3 text-[11px] font-medium transition ${
                                              active
                                                ? 'border-[#C65137] bg-[#C65137] text-white'
                                                : 'border-[#EAE8E5] bg-white text-[#302D2B]'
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
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={handleAddCreateItem}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#C65137]/55 bg-[#FDF6F4]/70 px-4 text-xs font-bold text-[#C65137] transition hover:bg-[#FDF6F4] active:scale-[0.99]"
                >
                  <Plus className="h-4 w-4" />
                  เพิ่มชิ้นงานอีกแบบในออเดอร์นี้ (ลูกค้าใช้ลิงก์เดียว)
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-[#302D2B]">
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
                  <label className="mb-1.5 block text-sm font-semibold text-[#302D2B]">
                    รหัสออเดอร์ (เว้นว่างให้รันอัตโนมัติ)
                  </label>
                  <input
                    type="text"
                    value={newOrderCode}
                    onChange={(e) => setNewOrderCode(e.target.value)}
                    placeholder={`เช่น ${buildPreviewOrderCodePrefix(
                      primaryCreateProduct,
                      newOrderDate,
                      firstCreateItem?.preselectVariants
                        ? firstCreateItem.selectedVariant.frame_color
                        : undefined,
                    )}`}
                    className="input-minimal font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-[#302D2B]">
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
                  <label className="mb-1.5 block text-sm font-semibold text-[#302D2B]">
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
                <label className="mb-1.5 block text-xs font-semibold text-[#302D2B]">
                  สถานะเริ่มต้นของออเดอร์
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewInitialStatus('PENDING_UPLOAD')}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold transition ${
                      newInitialStatus === 'PENDING_UPLOAD'
                        ? 'border-[#302D2B] bg-[#302D2B] text-white'
                        : 'border-[#EAE8E5] bg-white text-[#302D2B] hover:bg-[#F7F6F4]'
                    }`}
                  >
                    โอนแล้ว (รอส่งรูป)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewInitialStatus('PENDING_PAYMENT')}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold transition ${
                      newInitialStatus === 'PENDING_PAYMENT'
                        ? 'border-[#E04800] bg-[#FF5500] text-white shadow-[0_2px_10px_rgba(255,85,0,0.35)]'
                        : 'border-[#FF5500]/45 bg-[#FFF7F2] text-[#E04800] hover:bg-[#FFECE0]'
                    }`}
                  >
                    รอโอนเงิน
                  </button>
                </div>
              </div>

              {/* Lightweight Economics Capture (saved into order stats) */}
              <div className="rounded-2xl border border-[#EAE8E5] bg-[#FAF9F7] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#302D2B]">
                    ยอดเงินออเดอร์ (บันทึกเข้าสถิติ)
                  </span>
                  <span className="rounded-full bg-[#E5F6ED] px-2.5 py-0.5 text-xs font-bold text-[#146145] tabular-nums">
                    {newEconPaymentMethod === 'COD' ? 'ยอดเก็บปลายทาง' : 'สุทธิ'} ฿
                    {effectiveCreateGrandTotal.toLocaleString('th-TH')}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">
                      ราคาสินค้า
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={effectiveCreateSubtotal === 0 ? '' : String(effectiveCreateSubtotal)}
                      onChange={(e) => {
                        setNewEconSubtotal(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0);
                        setNewEconSubtotalEdited(true);
                      }}
                      className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">
                      ค่าส่ง
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={newEconShipping === 0 ? '' : String(newEconShipping)}
                      onChange={(e) =>
                        setNewEconShipping(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                      }
                      className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#78726D]">
                      ส่วนลด
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={newEconDiscount === 0 ? '' : String(newEconDiscount)}
                      onChange={(e) =>
                        setNewEconDiscount(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                      }
                      className="input-minimal bg-white py-1.5 text-right text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {[0, 50, 60].map((fee) => (
                      <button
                        key={fee}
                        type="button"
                        onClick={() => setNewEconShipping(fee)}
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                          newEconShipping === fee
                            ? 'border-[#C65137] bg-[#FDF6F4] text-[#C65137]'
                            : 'border-[#EAE8E5] bg-white text-[#78726D]'
                        }`}
                      >
                        {fee === 0 ? 'ส่งฟรี' : `ส่ง ${fee}`}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex rounded-full border border-[#EAE8E5] bg-white p-0.5">
                    {(['TRANSFER', 'COD'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => {
                          setNewEconPaymentMethod(pm);
                          if (pm === 'COD' && newEconCodFee === 0) {
                            const defCod = loadBillSettings().defaultCodFee;
                            if (defCod > 0) setNewEconCodFee(defCod);
                          }
                        }}
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                          newEconPaymentMethod === pm
                            ? pm === 'COD'
                              ? 'bg-[#F59E0B] text-white'
                              : 'bg-[#302D2B] text-white'
                            : 'text-[#78726D]'
                        }`}
                      >
                        {pm === 'COD' ? 'ปลายทาง (COD)' : 'โอนเงิน'}
                      </button>
                    ))}
                  </div>
                </div>

                {newEconPaymentMethod === 'COD' && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-amber-950">
                        ค่าธรรมเนียมเก็บปลายทาง (COD)
                      </label>
                      <div className="relative w-24">
                        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-amber-700">
                          +฿
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={newEconCodFee === 0 ? '' : String(newEconCodFee)}
                          onChange={(e) =>
                            setNewEconCodFee(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
                          }
                          placeholder="0"
                          className="input-minimal bg-white py-1 pl-7 pr-2 text-right text-xs font-bold text-amber-950 tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {[0, 20, 30, 40, 50].map((fee) => (
                        <button
                          key={fee}
                          type="button"
                          onClick={() => setNewEconCodFee(fee)}
                          className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition ${
                            newEconCodFee === fee
                              ? 'border-amber-600 bg-amber-600 text-white'
                              : 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          {fee === 0 ? 'ฟรี' : `+${fee}.-`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#302D2B]">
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
                <label className="mb-1.5 block text-sm font-semibold text-[#302D2B]">
                  หมายเหตุเบื้องต้น
                </label>
                <textarea
                  rows={2}
                  value={newCustomerNote}
                  onChange={(e) => setNewCustomerNote(e.target.value)}
                  className="input-minimal resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#C65137] px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-[#AE422A] disabled:opacity-50"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    กำลังสร้างออเดอร์...
                  </>
                ) : totalCreatePieces >= 2 ? (
                  `สร้างออเดอร์รวม ${totalCreatePieces} ชิ้น (ลิงก์เดียว)`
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
