import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Camera,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdminStats,
  AuthStatus,
  MediaAsset,
  Order,
  OrderStatus,
  Product,
  StoreSettings,
} from '../types.ts';
import { BottleVisual } from './BottleVisual.tsx';
import { ContactSettingsPanel } from './ContactSettingsPanel.tsx';
import { ImagePicker } from './ImagePicker.tsx';
import { SiteContentEditor } from './SiteContentEditor.tsx';
import {
  DEFAULT_SITE_CONTENT,
  normalizeSiteContent,
  type SiteContent,
} from '../lib/siteContent.ts';

const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_shake_trio_1798022971568.jpg';
const DEFAULT_LAB_BANNER_IMAGE = '/src/assets/images/banner_lab_quality_1798022973462.jpg';

const ORDER_STATUSES: OrderStatus[] = [
  'Pending',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const STATUS_FILTERS: Array<'All' | OrderStatus> = [
  'All',
  'Pending',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

interface AdminDashboardProps {
  token: string | null;
  username: string | null;
  onAuthenticated: (token: string, username: string) => void;
  onLogout: () => void;
  onNavigateStore: () => void;
}

interface ProductFormState {
  id: number | null;
  name: string;
  badge: string;
  sub: string;
  label: string;
  price: string;
  stock: string;
  cap_color: string;
  image_url: string;
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  name: '',
  badge: '30g Protein',
  sub: 'Whey Isolate Recovery',
  label: '',
  price: '39',
  stock: '25',
  cap_color: '#143d66',
  image_url: '',
};

export function AdminDashboard({
  token,
  username,
  onAuthenticated,
  onLogout,
  onNavigateStore,
}: AdminDashboardProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  // Login / Setup fields
  const [formUser, setFormUser] = useState('');
  const [formPass, setFormPass] = useState('');
  const [formConfirm, setFormConfirm] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<
    'products' | 'orders' | 'images' | 'contact' | 'content'
  >('products');
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [heroImageDraft, setHeroImageDraft] = useState(DEFAULT_HERO_IMAGE);
  const [bannerImageDraft, setBannerImageDraft] = useState(DEFAULT_LAB_BANNER_IMAGE);
  const [savedContent, setSavedContent] = useState<SiteContent>(DEFAULT_SITE_CONTENT);
  const [contentDraft, setContentDraft] = useState<SiteContent>(DEFAULT_SITE_CONTENT);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingContent, setSavingContent] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [productQuery, setProductQuery] = useState('');
  const [orderFilter, setOrderFilter] = useState<'All' | OrderStatus>('All');

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [productForm, setProductForm] = useState<ProductFormState>(EMPTY_FORM);
  const [productError, setProductError] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((options.headers as Record<string, string>) || {}),
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(url, { ...options, headers });
      if (res.status === 401) {
        onLogout();
        throw new Error('Your session expired. Please sign in again.');
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Request failed.');
      }
      return data;
    },
    [token, onLogout],
  );

  useEffect(() => {
    let active = true;
    async function checkStatus() {
      setAuthLoading(true);
      try {
        const res = await fetch('/api/auth/status');
        if (!res.ok) throw new Error('Unable to reach server.');
        const data = (await res.json()) as AuthStatus;
        if (active) setAuthStatus(data);
      } catch (err) {
        if (active) {
          setAuthError(err instanceof Error ? err.message : 'Connection error.');
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    }
    checkStatus();
    return () => {
      active = false;
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setDataLoading(true);
    setDataError(null);
    try {
      const [statsRes, prodsRes, ordersRes, assetsRes, settingsRes] = await Promise.all([
        authFetch('/api/admin/stats'),
        authFetch('/api/products'),
        authFetch('/api/admin/orders'),
        authFetch('/api/admin/assets'),
        authFetch('/api/settings'),
      ]);
      setStats(statsRes as AdminStats);
      setProducts(prodsRes as Product[]);
      setOrders(ordersRes as Order[]);
      setAssets(assetsRes as MediaAsset[]);
      const settings = settingsRes as StoreSettings;
      if (settings.hero_image_url) setHeroImageDraft(settings.hero_image_url);
      if (settings.lab_banner_image_url) setBannerImageDraft(settings.lab_banner_image_url);
      if (settings.content) {
        const normalized = normalizeSiteContent(settings.content);
        setSavedContent(normalized);
        setContentDraft(normalized);
      }
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load dashboard data.');
    } finally {
      setDataLoading(false);
    }
  }, [token, authFetch]);

  useEffect(() => {
    if (token) {
      loadDashboard();
    }
  }, [token, loadDashboard]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [notice]);

  async function handleSetupSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (formPass !== formConfirm) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: formUser, password: formPass }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Setup failed.');
      setAuthStatus({ configured: true, mode: 'db' });
      setFormPass('');
      setFormConfirm('');
      onAuthenticated(data.token, data.username);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: formUser, password: formPass }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sign in failed.');
      setFormPass('');
      onAuthenticated(data.token, data.username);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  function openAddModal() {
    setProductForm(EMPTY_FORM);
    setProductError(null);
    setModalOpen(true);
  }

  function openEditModal(p: Product) {
    setProductForm({
      id: p.id,
      name: p.name,
      badge: p.badge,
      sub: p.sub,
      label: p.label,
      price: String(p.price),
      stock: String(p.stock),
      cap_color: p.cap_color,
      image_url: p.image_url ?? '',
    });
    setProductError(null);
    setModalOpen(true);
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setProductError(null);
    setSavingProduct(true);
    const payload = {
      name: productForm.name,
      badge: productForm.badge,
      sub: productForm.sub,
      label: productForm.label,
      price: Number(productForm.price),
      stock: Number(productForm.stock),
      cap_color: productForm.cap_color,
      image_url: productForm.image_url.trim() || null,
    };
    try {
      if (productForm.id !== null) {
        await authFetch(`/api/admin/products/${productForm.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice(`Updated ${productForm.name}.`);
      } else {
        await authFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(`Added ${productForm.name} to the catalog.`);
      }
      setModalOpen(false);
      await loadDashboard();
    } catch (err) {
      setProductError(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSavingProduct(false);
    }
  }

  async function confirmDeleteProduct() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await authFetch(`/api/admin/products/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setNotice(`Removed ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await loadDashboard();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to delete product.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleOrderStatus(orderId: number, status: OrderStatus) {
    try {
      await authFetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Order #${orderId} updated to ${status}.`);
      await loadDashboard();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to update order.');
    }
  }

  async function handleUploadImage(dataUrl: string): Promise<string> {
    const res = (await authFetch('/api/admin/uploads', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    })) as { url: string };
    const nextAssets = (await authFetch('/api/admin/assets')) as MediaAsset[];
    setAssets(nextAssets);
    return res.url;
  }

  async function handleDeleteAsset(filename: string): Promise<void> {
    await authFetch(`/api/admin/uploads/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    });
    const nextAssets = (await authFetch('/api/admin/assets')) as MediaAsset[];
    setAssets(nextAssets);
    setNotice('Deleted uploaded image.');
  }

  async function handleSaveStorefrontImages() {
    setSavingSettings(true);
    setDataError(null);
    try {
      const updated = (await authFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          hero_image_url: heroImageDraft.trim() || DEFAULT_HERO_IMAGE,
          lab_banner_image_url: bannerImageDraft.trim() || DEFAULT_LAB_BANNER_IMAGE,
        }),
      })) as StoreSettings;
      setHeroImageDraft(updated.hero_image_url);
      setBannerImageDraft(updated.lab_banner_image_url);
      setNotice('Storefront images saved.');
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to save storefront images.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveSiteContent(nextContent: SiteContent) {
    setSavingContent(true);
    setDataError(null);
    try {
      const updated = (await authFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ content: nextContent }),
      })) as StoreSettings;
      const normalized = normalizeSiteContent(updated.content);
      setSavedContent(normalized);
      setContentDraft(normalized);
      setNotice(
        activeTab === 'contact' ? 'Contact numbers saved.' : 'Website content saved.',
      );
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to save website content.');
    } finally {
      setSavingContent(false);
    }
  }

  const contentDirty =
    JSON.stringify(contentDraft) !== JSON.stringify(savedContent);

  const contactDirty =
    contentDraft.contact_phone !== savedContent.contact_phone ||
    contentDraft.whatsapp_number !== savedContent.whatsapp_number ||
    contentDraft.telegram_contact !== savedContent.telegram_contact;

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.badge} ${p.sub} ${p.label}`.toLowerCase().includes(q),
    );
  }, [products, productQuery]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'All') return orders;
    return orders.filter((o) => o.status === orderFilter);
  }, [orders, orderFilter]);

  // ==================== AUTHENTICATION SCREEN ====================
  if (!token) {
    const isSetup = authStatus?.mode === 'setup';

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#edf3f9] px-4 py-8 sm:px-6 sm:py-12">
        <div className="w-full max-w-md rounded-2xl border border-[#dce6f0] bg-white p-6 shadow-[0_12px_32px_rgba(9,32,53,0.08)] sm:p-8">
          <div className="mb-6 flex items-center justify-between">
            <span className="text-base font-bold tracking-tight text-[#092035]">
              RushModa
            </span>
            <button
              type="button"
              onClick={onNavigateStore}
              className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#52687c] hover:text-[#092035]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Storefront</span>
            </button>
          </div>

          {authLoading ? (
            <div className="py-10 text-center text-sm text-[#52687c]">
              Checking admin configuration…
            </div>
          ) : isSetup ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div>
                <h1 className="mb-1.5 text-2xl font-bold text-[#092035]">
                  Create Admin Account
                </h1>
                <p className="text-sm leading-relaxed text-[#52687c]">
                  First-time setup. Choose a username and password (8+ characters) to lock and
                  protect your store dashboard.
                </p>
              </div>
              {authError && (
                <p className="rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
                  {authError}
                </p>
              )}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#092035]">
                  Username
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={formUser}
                  onChange={(e) => setFormUser(e.target.value)}
                  placeholder="e.g. storeadmin"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#092035]">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={formPass}
                  onChange={(e) => setFormPass(e.target.value)}
                  placeholder="At least 8 characters"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#092035]">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={formConfirm}
                  onChange={(e) => setFormConfirm(e.target.value)}
                  placeholder="Re-enter password"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white transition-colors hover:bg-[#143656] disabled:opacity-65"
              >
                {authSubmitting ? 'Saving…' : 'Claim Admin Access'}
              </button>
              <p className="text-center text-xs text-[#52687c]">
                For production deployments, you can also set <code className="font-mono">ADMIN_USER</code> and <code className="font-mono">ADMIN_PASS</code> in Secrets.
              </p>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <h1 className="mb-1.5 text-2xl font-bold text-[#092035]">Admin Sign In</h1>
                <p className="text-sm text-[#52687c]">
                  Sign in to manage protein shakes, stock levels, and customer orders.
                </p>
              </div>
              {authError && (
                <p className="rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
                  {authError}
                </p>
              )}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#092035]">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={formUser}
                  onChange={(e) => setFormUser(e.target.value)}
                  autoComplete="username"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#092035]">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={formPass}
                  onChange={(e) => setFormPass(e.target.value)}
                  autoComplete="current-password"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white transition-colors hover:bg-[#143656] disabled:opacity-65"
              >
                {authSubmitting ? 'Signing in…' : 'Sign In'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // ==================== DASHBOARD SHELL ====================
  return (
    <div className="min-h-screen bg-[#edf3f9] text-[#0c2338]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#092035] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span className="shrink-0 text-base font-bold tracking-tight whitespace-nowrap">
              RushModa
            </span>
            <span className="hidden text-sm text-white/45 sm:inline" aria-hidden="true">
              /
            </span>
            <span className="hidden truncate text-sm text-white/80 sm:inline">
              Admin Dashboard
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {username && (
              <span className="hidden text-xs text-white/75 md:inline">{username}</span>
            )}
            <button
              type="button"
              onClick={onNavigateStore}
              className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/20 px-2.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-white/10 sm:px-3.5"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Storefront</span>
              <span className="sm:hidden">Store</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-2.5 text-xs font-semibold text-[#092035] whitespace-nowrap hover:bg-[#e8f0f7] sm:px-3.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {notice && (
          <div
            role="status"
            className="mb-5 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-2.5 text-sm font-medium text-[#166534]"
          >
            {notice}
          </div>
        )}
        {dataError && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-2.5 text-sm text-[#991b1b] sm:gap-4">
            <span className="min-w-0 flex-1">{dataError}</span>
            <button
              type="button"
              onClick={() => setDataError(null)}
              className="shrink-0 cursor-pointer font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* KPI STRIP */}
        <section className="mb-6 grid grid-cols-2 gap-3 sm:mb-7 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Total Revenue</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              ${stats ? stats.revenue.toFixed(2) : '0.00'}
            </p>
            <p className="mt-1 text-[11px] text-[#647b91] sm:text-xs">Excluding cancelled</p>
          </div>
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Total Orders</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              {stats ? stats.totalOrders : 0}
            </p>
            <p className="mt-1 text-[11px] text-[#647b91] sm:text-xs">All time orders</p>
          </div>
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Pending Orders</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              {stats ? stats.pendingOrders : 0}
            </p>
            <p className="mt-1 text-[11px] text-[#647b91] sm:text-xs">Awaiting fulfillment</p>
          </div>
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Active Shakes</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              {stats ? stats.totalProducts : 0}
            </p>
            <p
              className={`mt-1 text-[11px] sm:text-xs ${
                stats && stats.lowStock > 0
                  ? 'font-semibold text-[#b45309]'
                  : 'text-[#647b91]'
              }`}
            >
              {stats ? `${stats.lowStock} low stock (≤10)` : 'Loading inventory'}
            </p>
          </div>
        </section>

        {/* TABS */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#e0eaf4] p-1">
            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'products'
                  ? 'bg-white text-[#092035] shadow-sm'
                  : 'text-[#496075] hover:text-[#092035]'
              }`}
            >
              Products Inventory
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'orders'
                  ? 'bg-white text-[#092035] shadow-sm'
                  : 'text-[#496075] hover:text-[#092035]'
              }`}
            >
              Customer Orders
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('images')}
              className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'images'
                  ? 'bg-white text-[#092035] shadow-sm'
                  : 'text-[#496075] hover:text-[#092035]'
              }`}
            >
              Storefront Images
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('contact')}
              className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'contact'
                  ? 'bg-white text-[#092035] shadow-sm'
                  : 'text-[#496075] hover:text-[#092035]'
              }`}
            >
              Contact
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('content')}
              className={`cursor-pointer rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === 'content'
                  ? 'bg-white text-[#092035] shadow-sm'
                  : 'text-[#496075] hover:text-[#092035]'
              }`}
            >
              Site Content
            </button>
          </div>

          <button
            type="button"
            onClick={loadDashboard}
            disabled={dataLoading}
            className="flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 self-start rounded-lg border border-[#d2dfec] bg-white px-3.5 text-xs font-semibold text-[#092035] whitespace-nowrap hover:bg-[#f4f7fb] disabled:opacity-60 sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* PRODUCTS TAB */}
        {activeTab === 'products' ? (
          <section className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white">
            <div className="flex flex-col justify-between gap-3 border-b border-[#e4ecf4] p-4 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#647b91]" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Filter shakes..."
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-3 pl-9 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:h-9 sm:text-sm"
                />
              </div>
              <button
                type="button"
                onClick={openAddModal}
                className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-4 text-sm font-semibold text-white whitespace-nowrap hover:bg-[#143656] sm:h-9 sm:w-auto"
              >
                <Plus className="h-4 w-4" />
                <span>Add New Shake</span>
              </button>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[#edf2f7] md:hidden">
              {dataLoading && products.length === 0 ? (
                [0, 1, 2].map((i) => (
                  <div key={i} className="p-4">
                    <div className="h-16 animate-pulse rounded-lg bg-[#eef3f8]" />
                  </div>
                ))
              ) : filteredProducts.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-[#52687c]">
                  No shakes found. Add a product to populate the storefront.
                </p>
              ) : (
                filteredProducts.map((p) => (
                  <div key={p.id} className="space-y-3 p-4">
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        title="Change product image"
                        aria-label={`Change image for ${p.name}`}
                        className="relative h-14 w-14 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-[#e4ecf4] bg-[#f4f7fb]"
                      >
                        <BottleVisual
                          name={p.name}
                          label={p.label}
                          badge={p.badge}
                          capColor={p.cap_color}
                          imageUrl={p.image_url}
                          compact
                        />
                        <span className="absolute right-0.5 bottom-0.5 flex h-5 w-5 items-center justify-center rounded bg-[#092035]/80 text-white">
                          <Camera className="h-3 w-3" />
                        </span>
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate font-semibold text-[#092035]">{p.name}</p>
                          <span className="shrink-0 font-mono text-sm font-semibold text-[#092035] tabular-nums">
                            ${Number(p.price).toFixed(2)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#52687c]">
                          <span className="font-medium text-[#0c2338]">{p.badge}</span> · {p.sub}
                        </p>
                        <div className="mt-1 flex items-center gap-3 text-xs">
                          <span className="font-mono text-[#3b5268]">{p.label}</span>
                          <span
                            className={`font-mono tabular-nums ${
                              p.stock === 0
                                ? 'font-semibold text-[#991b1b]'
                                : p.stock <= 10
                                  ? 'font-semibold text-[#b45309]'
                                  : 'text-[#52687c]'
                            }`}
                          >
                            Stock: {p.stock}
                            {p.stock === 0 ? ' (Out)' : p.stock <= 10 ? ' (Low)' : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#fee2e2] px-3 text-xs font-semibold text-[#991b1b] hover:bg-[#fecaca]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e4ecf4] bg-[#f8fbff] text-xs font-semibold text-[#52687c]">
                    <th className="px-5 py-3">Shake</th>
                    <th className="px-4 py-3">Formula</th>
                    <th className="px-4 py-3">Label</th>
                    <th className="px-4 py-3 text-right">Price</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2f7]">
                  {dataLoading && products.length === 0 ? (
                    [0, 1, 2].map((i) => (
                      <tr key={i}>
                        <td colSpan={6} className="px-5 py-4">
                          <div className="h-8 animate-pulse rounded bg-[#eef3f8]" />
                        </td>
                      </tr>
                    ))
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#52687c]">
                        No shakes found. Add a product to populate the storefront.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-[#f8fbff]">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              title="Change product image"
                              aria-label={`Change image for ${p.name}`}
                              className="group relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-[#e4ecf4] bg-[#f4f7fb]"
                            >
                              <BottleVisual
                                name={p.name}
                                label={p.label}
                                badge={p.badge}
                                capColor={p.cap_color}
                                imageUrl={p.image_url}
                                compact
                              />
                              <span className="absolute inset-0 flex items-center justify-center bg-[#092035]/55 text-white opacity-0 transition-opacity group-hover:opacity-100">
                                <Camera className="h-3.5 w-3.5" />
                              </span>
                            </button>
                            <span className="font-semibold text-[#092035]">{p.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#52687c]">
                          <span className="font-medium text-[#0c2338]">{p.badge}</span>
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          <span>{p.sub}</span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#3b5268]">
                          {p.label}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-medium text-[#092035] tabular-nums">
                          ${Number(p.price).toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <span
                            className={
                              p.stock === 0
                                ? 'font-semibold text-[#991b1b]'
                                : p.stock <= 10
                                  ? 'font-semibold text-[#b45309]'
                                  : 'text-[#092035]'
                            }
                          >
                            {p.stock}
                          </span>
                          {p.stock === 0 && (
                            <span className="ml-1.5 font-sans text-xs font-medium text-[#991b1b]">
                              Out
                            </span>
                          )}
                          {p.stock > 0 && p.stock <= 10 && (
                            <span className="ml-1.5 font-sans text-xs font-medium text-[#b45309]">
                              Low
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-[#d2dfec] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md bg-[#fee2e2] px-2.5 text-xs font-semibold text-[#991b1b] hover:bg-[#fecaca]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : activeTab === 'orders' ? (
          /* ORDERS TAB */
          <section className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white">
            <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-[#e4ecf4] p-3.5 sm:flex-wrap sm:p-4">
              {STATUS_FILTERS.map((st) => {
                const active = orderFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setOrderFilter(st)}
                    className={`shrink-0 cursor-pointer rounded-md px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors sm:py-1.5 ${
                      active
                        ? 'bg-[#092035] text-white'
                        : 'bg-[#f4f7fb] text-[#496075] hover:text-[#092035]'
                    }`}
                  >
                    {st}
                  </button>
                );
              })}
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[#edf2f7] md:hidden">
              {filteredOrders.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-[#52687c]">
                  {orderFilter === 'All'
                    ? 'No customer orders have been placed yet.'
                    : `No ${orderFilter.toLowerCase()} orders found.`}
                </p>
              ) : (
                filteredOrders.map((order) => (
                  <div key={order.id} className="space-y-2.5 p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-sm font-bold text-[#092035] tabular-nums">
                        Order #{order.id}
                      </span>
                      <span className="font-mono text-xs text-[#52687c] tabular-nums">
                        {new Date(order.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#092035]">{order.customer_name}</p>
                      <p className="text-xs break-all text-[#52687c]">
                        {order.customer_email} · {order.customer_phone}
                      </p>
                      <p className="text-xs text-[#647b91]">{order.shipping_address}</p>
                    </div>
                    <div className="rounded-lg bg-[#f8fbff] px-3 py-2 text-xs leading-relaxed text-[#0c2338]">
                      {order.items.map((item) => (
                        <div key={item.id}>
                          <span className="font-mono tabular-nums">{item.quantity}×</span>{' '}
                          {item.product_name}
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="font-mono text-sm font-bold text-[#092035] tabular-nums">
                        ${Number(order.total_amount).toFixed(2)}
                      </span>
                      <select
                        aria-label={`Update status for order ${order.id}`}
                        value={order.status}
                        onChange={(e) =>
                          handleOrderStatus(order.id, e.target.value as OrderStatus)
                        }
                        className="h-10 cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-3 text-xs font-semibold text-[#092035] focus:border-[#143656] focus:outline-none"
                      >
                        {ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[740px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e4ecf4] bg-[#f8fbff] text-xs font-semibold text-[#52687c]">
                    <th className="px-5 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Items</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2f7]">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#52687c]">
                        {orderFilter === 'All'
                          ? 'No customer orders have been placed yet.'
                          : `No ${orderFilter.toLowerCase()} orders found.`}
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => (
                      <tr key={order.id} className="align-top hover:bg-[#f8fbff]">
                        <td className="px-5 py-3.5 font-mono font-semibold text-[#092035] tabular-nums">
                          #{order.id}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-[#092035]">{order.customer_name}</p>
                          <p className="text-xs text-[#52687c]">
                            {order.customer_email} · {order.customer_phone}
                          </p>
                          <p className="text-xs text-[#647b91]">{order.shipping_address}</p>
                        </td>
                        <td className="px-4 py-3.5 text-xs leading-relaxed text-[#0c2338]">
                          {order.items.map((item) => (
                            <div key={item.id}>
                              <span className="font-mono tabular-nums">{item.quantity}×</span>{' '}
                              {item.product_name}
                            </div>
                          ))}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#092035] tabular-nums">
                          ${Number(order.total_amount).toFixed(2)}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#52687c] tabular-nums">
                          {new Date(order.created_at).toLocaleDateString()}
                        </td>
                        <td className="px-5 py-3.5">
                          <select
                            aria-label={`Update status for order ${order.id}`}
                            value={order.status}
                            onChange={(e) =>
                              handleOrderStatus(order.id, e.target.value as OrderStatus)
                            }
                            className="h-9 cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] focus:border-[#143656] focus:outline-none"
                          >
                            {ORDER_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : activeTab === 'images' ? (
          /* STOREFRONT IMAGES TAB */
          <section className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6">
                <h2 className="mb-1 text-base font-bold text-[#092035]">Hero Showcase Image</h2>
                <p className="mb-4 text-xs text-[#52687c]">
                  Displayed on the right side of the homepage hero section.
                </p>
                <div className="mb-4 aspect-[4/3] w-full overflow-hidden rounded-lg border border-[#e4ecf4] bg-[#edf3f9]">
                  <img
                    src={heroImageDraft || DEFAULT_HERO_IMAGE}
                    alt="Hero showcase preview"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = DEFAULT_HERO_IMAGE;
                    }}
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                <ImagePicker
                  value={heroImageDraft}
                  onChange={setHeroImageDraft}
                  assets={assets}
                  onUploadFile={handleUploadImage}
                  onDeleteAsset={handleDeleteAsset}
                  resetLabel="Reset default"
                  resetValue={DEFAULT_HERO_IMAGE}
                />
              </div>

              <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-6">
                <h2 className="mb-1 text-base font-bold text-[#092035]">
                  Lab Quality Banner Image
                </h2>
                <p className="mb-4 text-xs text-[#52687c]">
                  Displayed inside the dark navy quality testing banner on the homepage.
                </p>
                <div className="mb-4 aspect-[4/3] w-full overflow-hidden rounded-lg border border-[#e4ecf4] bg-[#092035]">
                  <img
                    src={bannerImageDraft || DEFAULT_LAB_BANNER_IMAGE}
                    alt="Lab quality banner preview"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = DEFAULT_LAB_BANNER_IMAGE;
                    }}
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                <ImagePicker
                  value={bannerImageDraft}
                  onChange={setBannerImageDraft}
                  assets={assets}
                  onUploadFile={handleUploadImage}
                  onDeleteAsset={handleDeleteAsset}
                  resetLabel="Reset default"
                  resetValue={DEFAULT_LAB_BANNER_IMAGE}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleSaveStorefrontImages}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] px-6 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65 sm:h-10 sm:w-auto"
              >
                {savingSettings ? 'Saving…' : 'Save Storefront Images'}
              </button>
            </div>
          </section>
        ) : activeTab === 'contact' ? (
          /* CONTACT NUMBERS TAB */
          <ContactSettingsPanel
            value={contentDraft}
            onChange={setContentDraft}
            onSave={handleSaveSiteContent}
            saving={savingContent}
            dirty={contactDirty}
          />
        ) : (
          /* SITE CONTENT TAB */
          <SiteContentEditor
            value={contentDraft}
            onChange={setContentDraft}
            onSave={handleSaveSiteContent}
            saving={savingContent}
            dirty={contentDirty}
          />
        )}
      </main>

      {/* ADD / EDIT PRODUCT MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/50 p-4 backdrop-blur-[2px]"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#dce6f0] bg-white p-4 shadow-[0_24px_48px_rgba(9,32,53,0.22)] sm:p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#092035]">
                {productForm.id !== null ? 'Edit Shake' : 'Add New Shake'}
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-4 flex items-center gap-4 rounded-xl border border-[#e4ecf4] bg-[#f4f7fb] p-3">
              <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-white">
                <BottleVisual
                  name={productForm.name || 'Preview'}
                  label={productForm.label || 'RUSHMODA'}
                  badge={productForm.badge || '30g Protein'}
                  capColor={productForm.cap_color}
                  imageUrl={productForm.image_url || null}
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#52687c]">
                  {productForm.badge || 'Nutrition highlight'}
                </p>
                <p className="truncate text-base font-bold text-[#092035]">
                  {productForm.name || 'Shake Name'}
                </p>
                <p className="truncate text-xs text-[#52687c]">
                  {productForm.sub || 'Formula subtitle'} ·{' '}
                  <span className="font-mono tabular-nums">
                    ${Number(productForm.price || 0).toFixed(2)}
                  </span>
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Shake Name / Flavor
                </label>
                <input
                  type="text"
                  required
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  placeholder="e.g. Strawberry Cream"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-base focus:border-[#143656] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Highlight
                  </label>
                  <input
                    type="text"
                    required
                    value={productForm.badge}
                    onChange={(e) => setProductForm({ ...productForm, badge: e.target.value })}
                    placeholder="e.g. 30g Protein"
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-base focus:border-[#143656] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Bottle Label
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={productForm.label}
                    onChange={(e) =>
                      setProductForm({ ...productForm, label: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. BERRY"
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-base focus:border-[#143656] focus:outline-none sm:text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Formula Subtitle
                </label>
                <input
                  type="text"
                  required
                  value={productForm.sub}
                  onChange={(e) => setProductForm({ ...productForm, sub: e.target.value })}
                  placeholder="e.g. Whey Isolate Recovery"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 text-base focus:border-[#143656] focus:outline-none sm:text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Price ($)
                  </label>
                  <input
                    type="number"
                    required
                    step="0.01"
                    min="0.01"
                    value={productForm.price}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-base tabular-nums focus:border-[#143656] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Stock Qty
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="1"
                    value={productForm.stock}
                    onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })}
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] px-3 font-mono text-base tabular-nums focus:border-[#143656] focus:outline-none sm:text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#092035]">
                    Cap Color
                  </label>
                  <input
                    type="color"
                    value={productForm.cap_color}
                    onChange={(e) =>
                      setProductForm({ ...productForm, cap_color: e.target.value })
                    }
                    className="h-10 w-full cursor-pointer rounded-lg border border-[#cbd9e8] bg-white p-1"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#092035]">
                  Product Image{' '}
                  <span className="font-normal text-[#647b91]">
                    (upload, choose from gallery, or paste URL)
                  </span>
                </label>
                <ImagePicker
                  value={productForm.image_url}
                  onChange={(url) => setProductForm({ ...productForm, image_url: url })}
                  assets={assets}
                  onUploadFile={handleUploadImage}
                  onDeleteAsset={handleDeleteAsset}
                  resetLabel="Use bottle illustration"
                  resetValue=""
                  urlPlaceholder="Leave blank to use the custom bottle illustration"
                />
              </div>
            </div>

            {productError && (
              <p className="mt-3 rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
                {productError}
              </p>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-11 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9] sm:h-10 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65 sm:h-10 sm:w-auto"
              >
                {savingProduct ? 'Saving…' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/50 p-4 backdrop-blur-[2px]"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#dce6f0] bg-white p-5 shadow-xl sm:p-6"
          >
            <h2 className="mb-2 text-lg font-bold text-[#092035]">Delete Shake?</h2>
            <p className="mb-5 text-sm leading-relaxed text-[#52687c]">
              Remove <strong className="text-[#092035]">{deleteTarget.name}</strong> from the
              live storefront? Past orders referencing this shake will remain intact.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-10 w-full cursor-pointer rounded-lg border border-[#d2dfec] bg-white px-4 text-sm font-semibold text-[#092035] hover:bg-[#edf3f9] sm:h-9 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDeleteProduct}
                className="h-10 w-full cursor-pointer rounded-lg bg-[#991b1b] px-4 text-sm font-semibold text-white hover:bg-[#7f1d1d] disabled:opacity-60 sm:h-9 sm:w-auto"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
