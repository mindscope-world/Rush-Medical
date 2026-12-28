import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  ArrowLeft,
  Camera,
  Copy,
  FileUp,
  LogOut,
  Mail,
  MailCheck,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdminMember,
  AdminStats,
  CertificateOfAnalysis,
  MediaAsset,
  Order,
  OrderStatus,
  Product,
} from '../types.ts';
import { BottleVisual } from './BottleVisual.tsx';
import { CoaAdminPanel } from './CoaAdminPanel.tsx';
import { ContactSettingsPanel } from './ContactSettingsPanel.tsx';
import { ImagePicker } from './ImagePicker.tsx';
import { PdfImportModal } from './PdfImportModal.tsx';
import { SiteContentEditor } from './SiteContentEditor.tsx';
import { AdminTeamPanel } from './AdminTeamPanel.tsx';
import { auth, googleProvider, OWNER_ADMIN_EMAIL } from '../lib/firebase.ts';
import {
  buildTelegramUrl,
  buildTelUrl,
  DEFAULT_SITE_CONTENT,
  formatOrderSummaryMessage,
  normalizeSiteContent,
  type SiteContent,
} from '../lib/siteContent.ts';
import {
  DEFAULT_HERO_IMAGE,
  DEFAULT_LAB_BANNER_IMAGE,
  deleteCloudMedia,
  fetchProducts,
  fetchStoreSettings,
  listAdmins,
  listCloudMediaMeta,
  listCoas,
  listOrders,
  removeProduct,
  saveCloudMedia,
  saveProduct,
  saveStoreSettings,
  seedStarterProducts,
  subscribeCoas,
  subscribeOrders,
  subscribeProducts,
  updateOrderStatus,
  verifyAdminAccess,
} from '../lib/storeService.ts';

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
  user: User | null;
  authReady: boolean;
  onNavigateStore: () => void;
}

interface ProductFormState {
  id: string | null;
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

type AuthMode = 'signin' | 'signup' | 'reset';

function mapAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not turned on yet. Open Firebase Console → Authentication → Sign-in method → Email/Password → Enable. Google Sign-In works immediately.';
    case 'auth/unauthorized-domain':
      return `This domain (${window.location.hostname}) is not authorized for sign-in yet. Add it under Firebase Console → Authentication → Settings → Authorized domains, then refresh and try again.`;
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Please allow popups for this site and try again.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Use Reset Password if you need a new link.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign In or Reset Password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your connection and try again.';
    default:
      if (err instanceof Error && err.message && !err.message.startsWith('{')) {
        return err.message;
      }
      return 'Unable to complete authentication right now.';
  }
}

function formatReadableError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.message.startsWith('{')) {
      try {
        const parsed = JSON.parse(err.message) as { error?: string };
        const raw = String(parsed.error || '').toLowerCase();
        if (raw.includes('permission') || raw.includes('insufficient')) {
          return 'Permission denied by database rules. Make sure your email is verified and authorized under Admins, then sign out and back in.';
        }
        if (raw.includes('offline') || raw.includes('network') || raw.includes('unavailable')) {
          return 'Database is temporarily unreachable. Check your internet connection and try again.';
        }
        if (raw.includes('unauthenticated')) {
          return 'Your session expired. Please sign out and sign in again.';
        }
      } catch {
        // Fall through to generic message
      }
      return fallback;
    }
    return err.message || fallback;
  }
  return fallback;
}

export function AdminDashboard({
  user,
  authReady,
  onNavigateStore,
}: AdminDashboardProps) {
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [passInput, setPassInput] = useState('');
  const [confirmPassInput, setConfirmPassInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // Authorization check state
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState(false);

  // Dashboard state
  const [activeTab, setActiveTab] = useState<
    'products' | 'orders' | 'coas' | 'images' | 'contact' | 'content' | 'admins'
  >('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [coas, setCoas] = useState<CertificateOfAnalysis[]>([]);
  const [admins, setAdmins] = useState<AdminMember[]>([]);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [heroImageDraft, setHeroImageDraft] = useState(DEFAULT_HERO_IMAGE);
  const [bannerImageDraft, setBannerImageDraft] = useState(DEFAULT_LAB_BANNER_IMAGE);
  const [savedContent, setSavedContent] = useState<SiteContent>(DEFAULT_SITE_CONTENT);
  const [contentDraft, setContentDraft] = useState<SiteContent>(DEFAULT_SITE_CONTENT);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingContent, setSavingContent] = useState(false);
  const [seedingCatalog, setSeedingCatalog] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [productQuery, setProductQuery] = useState('');
  const [orderQuery, setOrderQuery] = useState('');
  const [orderFilter, setOrderFilter] = useState<'All' | OrderStatus>('All');
  const seenOrderIdsRef = useRef<Set<string> | null>(null);

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [productForm, setProductForm] = useState<ProductFormState>(EMPTY_FORM);
  const [productError, setProductError] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [forwardingOrderId, setForwardingOrderId] = useState<string | null>(null);
  const [orderRepChoices, setOrderRepChoices] = useState<Record<string, string>>({});

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Track missing/broken images so legacy lost uploads are surfaced clearly
  const [brokenProductImages, setBrokenProductImages] = useState<Record<string, boolean>>({});
  const [brokenHeroImage, setBrokenHeroImage] = useState(false);
  const [brokenBannerImage, setBrokenBannerImage] = useState(false);

  const checkAdminRole = useCallback(async (currentUser: User | null) => {
    if (!currentUser || !currentUser.emailVerified) {
      setIsAdmin(false);
      setCheckingAccess(false);
      return;
    }
    setCheckingAccess(true);
    try {
      const allowed = await verifyAdminAccess(currentUser);
      setIsAdmin(allowed);
    } catch {
      setIsAdmin(false);
    } finally {
      setCheckingAccess(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void checkAdminRole(user);
  }, [authReady, user, checkAdminRole]);

  const mediaFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      if (!user) throw new Error('Please sign in first.');
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((options.headers as Record<string, string>) || {}),
        Authorization: `Bearer ${idToken}`,
      };
      const res = await fetch(url, { ...options, headers });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Media request failed.');
      }
      return data;
    },
    [user],
  );

  const loadDashboard = useCallback(async () => {
    if (!user || !user.emailVerified || !isAdmin) return;
    setDataLoading(true);
    setDataError(null);
    try {
      const [
        prodsRes,
        ordersRes,
        coasRes,
        settingsRes,
        adminsRes,
        serverAssetsRes,
        cloudAssetsRes,
      ] = await Promise.all([
        fetchProducts(),
        listOrders(),
        listCoas(),
        fetchStoreSettings(),
        listAdmins(),
        mediaFetch('/api/admin/assets').catch(() => [] as MediaAsset[]),
        listCloudMediaMeta(),
      ]);
      setProducts(prodsRes);
      setOrders(ordersRes);
      setCoas(coasRes);
      setAdmins(adminsRes);
      const studioAssets = (serverAssetsRes as MediaAsset[]).filter(
        (a) => a.source === 'studio',
      );
      const mergedAssets: MediaAsset[] = [...cloudAssetsRes, ...studioAssets];
      setAssets(mergedAssets);
      setBrokenProductImages({});
      setBrokenHeroImage(false);
      setBrokenBannerImage(false);
      setHeroImageDraft(settingsRes.hero_image_url || DEFAULT_HERO_IMAGE);
      setBannerImageDraft(settingsRes.lab_banner_image_url || DEFAULT_LAB_BANNER_IMAGE);
      const normalized = normalizeSiteContent(settingsRes.content);
      setSavedContent(normalized);
      setContentDraft(normalized);
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to load dashboard data.'));
    } finally {
      setDataLoading(false);
    }
  }, [user, isAdmin, mediaFetch]);

  useEffect(() => {
    if (!user || !user.emailVerified || !isAdmin) {
      seenOrderIdsRef.current = null;
      return;
    }
    void loadDashboard();
    const unsubscribeProducts = subscribeProducts(
      (nextProducts) => {
        setProducts(nextProducts);
      },
      (err) => {
        setDataError(formatReadableError(err, 'Unable to sync products.'));
      },
    );
    const unsubscribeOrders = subscribeOrders(
      (nextOrders) => {
        const previousIds = seenOrderIdsRef.current;
        if (previousIds) {
          const fresh = nextOrders.find((o) => !previousIds.has(o.id));
          if (fresh) {
            setNotice(
              `New order #${fresh.orderNumber} received from ${fresh.customer_name}.`,
            );
          }
        }
        seenOrderIdsRef.current = new Set(nextOrders.map((o) => o.id));
        setOrders(nextOrders);
      },
      (err) => {
        setDataError(formatReadableError(err, 'Unable to sync orders.'));
      },
    );
    const unsubscribeCoas = subscribeCoas(
      (nextCoas) => {
        setCoas(nextCoas);
      },
      (err) => {
        setDataError(formatReadableError(err, 'Unable to sync Certificates of Analysis.'));
      },
    );
    return () => {
      unsubscribeProducts();
      unsubscribeOrders();
      unsubscribeCoas();
    };
  }, [user, isAdmin, loadDashboard]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const stats: AdminStats = useMemo(() => {
    const revenue = orders
      .filter((o) => o.status !== 'Cancelled')
      .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const pendingOrders = orders.filter((o) => o.status === 'Pending').length;
    const lowStock = products.filter((p) => p.stock <= 10).length;
    return {
      revenue: Number(revenue.toFixed(2)),
      totalOrders: orders.length,
      pendingOrders,
      totalProducts: products.length,
      lowStock,
    };
  }, [orders, products]);

  async function handleGoogleSignIn() {
    setAuthError(null);
    setAuthSuccess(null);
    setAuthSubmitting(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleEmailAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    const cleanEmail = emailInput.trim();
    if (!cleanEmail) {
      setAuthError('Please enter your email address.');
      return;
    }

    if (authMode === 'reset') {
      setAuthSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setAuthSuccess(
          `Password reset link sent to ${cleanEmail}. Check your inbox and spam folder.`,
        );
      } catch (err) {
        setAuthError(mapAuthError(err));
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }

    if (authMode === 'signup') {
      if (passInput !== confirmPassInput) {
        setAuthError('Passwords do not match.');
        return;
      }
      setAuthSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, passInput);
        if (nameInput.trim()) {
          await updateProfile(cred.user, { displayName: nameInput.trim().slice(0, 80) });
        }
        await sendEmailVerification(cred.user);
        setPassInput('');
        setConfirmPassInput('');
        setAuthSuccess(
          `Account created! We sent a verification email to ${cleanEmail}.`,
        );
      } catch (err) {
        setAuthError(mapAuthError(err));
      } finally {
        setAuthSubmitting(false);
      }
      return;
    }

    // Sign in mode
    setAuthSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, passInput);
      setPassInput('');
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleResendVerification() {
    if (!user) return;
    setVerificationBusy(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await sendEmailVerification(user);
      setAuthSuccess(`Verification email resent to ${user.email}.`);
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleRecheckVerification() {
    if (!user) return;
    setVerificationBusy(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      await user.reload();
      await user.getIdToken(true);
      const refreshed = auth.currentUser;
      if (refreshed?.emailVerified) {
        await checkAdminRole(refreshed);
      } else {
        setAuthError('Your email is still not verified yet. Open the link in your inbox first.');
      }
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleSignOut() {
    setAuthError(null);
    setAuthSuccess(null);
    setIsAdmin(false);
    await signOut(auth);
  }

  async function handleSeedStarter() {
    setSeedingCatalog(true);
    setDataError(null);
    try {
      await seedStarterProducts();
      setNotice('Loaded 6 sample products into your catalog.');
      await loadDashboard();
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to load starter catalog.'));
    } finally {
      setSeedingCatalog(false);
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
        await saveProduct(payload, productForm.id);
        setBrokenProductImages((prev) => {
          if (!prev[productForm.id!]) return prev;
          const next = { ...prev };
          delete next[productForm.id!];
          return next;
        });
        setNotice(`Updated ${productForm.name} in your cloud catalog.`);
      } else {
        await saveProduct(payload, null);
        setNotice(`Saved ${productForm.name} permanently to your cloud catalog.`);
      }
      setModalOpen(false);
    } catch (err) {
      setProductError(formatReadableError(err, 'Unable to save product.'));
    } finally {
      setSavingProduct(false);
    }
  }

  async function confirmDeleteProduct() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await removeProduct(deleteTarget.id);
      setNotice(`Removed ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await loadDashboard();
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to delete product.'));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleOrderStatus(order: Order, status: OrderStatus) {
    try {
      await updateOrderStatus(order.id, status);
      setNotice(`Order #${order.orderNumber} updated to ${status}.`);
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to update order.'));
    }
  }

  function buildOrderMessage(order: Order): string {
    return formatOrderSummaryMessage(
      {
        orderNumber: order.orderNumber,
        status: order.status,
        createdAt: order.created_at,
        customerName: order.customer_name,
        customerEmail: order.customer_email,
        customerPhone: order.customer_phone,
        shippingAddress: order.shipping_address,
        totalAmount: order.total_amount,
        items: order.items.map((it) => ({
          productName: it.productName,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
        })),
      },
      savedContent.site_name,
    );
  }

  async function handleCopyOrder(order: Order) {
    try {
      await navigator.clipboard.writeText(buildOrderMessage(order));
      setNotice(`Copied Order #${order.orderNumber} summary.`);
    } catch {
      setDataError('Could not copy to clipboard in this browser.');
    }
  }

  async function handleForwardOrderToRep(order: Order, salesRepId: string) {
    if (!salesRepId) return;
    setForwardingOrderId(order.id);
    setDataError(null);
    try {
      const res = (await mediaFetch('/api/admin/orders/forward-telegram', {
        method: 'POST',
        body: JSON.stringify({
          siteName: savedContent.site_name,
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          createdAt: order.created_at,
          customerName: order.customer_name,
          customerEmail: order.customer_email,
          customerPhone: order.customer_phone,
          shippingAddress: order.shipping_address,
          totalAmount: order.total_amount,
          salesRepId,
          items: order.items.map((it) => ({
            productName: it.productName,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
          })),
        }),
      })) as { recipient?: string };
      setNotice(
        `Sent Order #${order.orderNumber} to ${res.recipient || 'Telegram sales rep'}.`,
      );
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to forward order to Telegram.'));
    } finally {
      setForwardingOrderId(null);
    }
  }

  const refreshAssets = useCallback(async () => {
    const [serverAssetsRes, cloudAssetsRes] = await Promise.all([
      mediaFetch('/api/admin/assets').catch(() => [] as MediaAsset[]),
      listCloudMediaMeta(),
    ]);
    const studioAssets = (serverAssetsRes as MediaAsset[]).filter(
      (a) => a.source === 'studio',
    );
    setAssets([...cloudAssetsRes, ...studioAssets]);
  }, [mediaFetch]);

  async function handleUploadImage(dataUrl: string, label?: string): Promise<string> {
    if (!user?.email) throw new Error('Please sign in first.');
    const saved = await saveCloudMedia({
      dataUrl,
      label,
      createdByEmail: user.email,
    });
    await refreshAssets();
    return saved.url;
  }

  async function handleDeleteAsset(filename: string): Promise<void> {
    if (filename.startsWith('img-')) {
      await deleteCloudMedia(filename);
    } else {
      await mediaFetch(`/api/admin/uploads/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });
    }
    await refreshAssets();
    setNotice('Deleted uploaded image.');
  }

  async function handleSaveStorefrontImages() {
    if (!user?.email) return;
    setSavingSettings(true);
    setDataError(null);
    try {
      const updated = await saveStoreSettings(
        {
          hero_image_url: heroImageDraft.trim() || DEFAULT_HERO_IMAGE,
          lab_banner_image_url: bannerImageDraft.trim() || DEFAULT_LAB_BANNER_IMAGE,
        },
        user.email,
      );
      setHeroImageDraft(updated.hero_image_url);
      setBannerImageDraft(updated.lab_banner_image_url);
      setNotice('Storefront images saved.');
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to save storefront images.'));
    } finally {
      setSavingSettings(false);
    }
  }

  async function handlePersistSiteContent(
    nextContent: SiteContent,
    customNotice?: string,
  ) {
    if (!user?.email) {
      throw new Error('Please sign in first.');
    }
    setSavingContent(true);
    setDataError(null);
    try {
      const updated = await saveStoreSettings({ content: nextContent }, user.email);
      const normalized = normalizeSiteContent(updated.content);
      setSavedContent(normalized);
      setContentDraft(normalized);
      setNotice(
        customNotice ||
          (activeTab === 'contact' ? 'Contact numbers saved.' : 'Website content saved.'),
      );
    } catch (err) {
      setDataError(formatReadableError(err, 'Unable to save website content.'));
      throw err;
    } finally {
      setSavingContent(false);
    }
  }

  async function handleSaveSiteContent(
    nextContent: SiteContent,
    customNotice?: string,
  ) {
    try {
      await handlePersistSiteContent(nextContent, customNotice);
    } catch {
      // Error already surfaced via setDataError
    }
  }

  const contentDirty =
    JSON.stringify(contentDraft) !== JSON.stringify(savedContent);

  const contactDirty =
    contentDraft.contact_phone !== savedContent.contact_phone ||
    contentDraft.whatsapp_number !== savedContent.whatsapp_number ||
    contentDraft.telegram_contact !== savedContent.telegram_contact ||
    contentDraft.telegram_routing_mode !== savedContent.telegram_routing_mode ||
    JSON.stringify(contentDraft.telegram_sales_reps) !==
      JSON.stringify(savedContent.telegram_sales_reps);

  const activeSalesReps = useMemo(
    () =>
      (savedContent.telegram_sales_reps || []).filter(
        (r) => r.active && r.telegram_connected && Boolean(r.chat_id.trim()),
      ),
    [savedContent.telegram_sales_reps],
  );

  const missingImageProducts = useMemo(
    () =>
      products.filter(
        (p) => Boolean(p.image_url && brokenProductImages[p.id]),
      ),
    [products, brokenProductImages],
  );

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.badge} ${p.sub} ${p.label}`.toLowerCase().includes(q),
    );
  }, [products, productQuery]);

  const filteredOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderFilter !== 'All' && o.status !== orderFilter) return false;
      if (!q) return true;
      const itemsText = o.items.map((i) => i.productName).join(' ');
      return `${o.orderNumber} ${o.customer_name} ${o.customer_email} ${o.customer_phone} ${o.shipping_address} ${itemsText}`
        .toLowerCase()
        .includes(q);
    });
  }, [orders, orderFilter, orderQuery]);

  // ==================== LOADING GATE ====================
  if (!authReady || checkingAccess) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#edf3f9] px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[#dce6f0] bg-white p-8 text-center shadow-[0_12px_32px_rgba(9,32,53,0.08)]">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-[#d2dfec] border-t-[#092035]" />
          <p className="text-sm font-medium text-[#52687c]">
            Verifying admin access…
          </p>
        </div>
      </div>
    );
  }

  // ==================== SIGN-IN / SIGN-UP / PASSWORD RESET ====================
  if (!user) {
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

          <div className="mb-5">
            <h1 className="mb-1 text-2xl font-bold text-[#092035]">
              {authMode === 'signup'
                ? 'Create Admin Account'
                : authMode === 'reset'
                  ? 'Reset Password'
                  : 'Admin Sign In'}
            </h1>
            <p className="text-sm leading-relaxed text-[#52687c]">
              {authMode === 'signup'
                ? 'Register with an authorized admin email and verify your inbox.'
                : authMode === 'reset'
                  ? 'Enter your admin email to receive a password reset link.'
                  : 'Sign in with Google or your email to manage RushModa.'}
            </p>
          </div>

          {/* Primary Google Sign-In */}
          <button
            type="button"
            disabled={authSubmitting}
            onClick={handleGoogleSignIn}
            className="flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg border border-[#cbd9e8] bg-white px-4 text-sm font-semibold text-[#092035] transition-colors hover:bg-[#f4f7fb] disabled:opacity-65"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-[#e4ecf4]" />
            <span className="text-[11px] font-semibold tracking-wide text-[#647b91] uppercase">
              Or use email
            </span>
            <div className="h-px flex-1 bg-[#e4ecf4]" />
          </div>

          {/* Mode tabs */}
          <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-[#e8eff7] p-1">
            {(
              [
                ['signin', 'Sign In'],
                ['signup', 'Create'],
                ['reset', 'Reset'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setAuthMode(mode);
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`cursor-pointer rounded-md py-1.5 text-xs font-semibold transition-colors ${
                  authMode === mode
                    ? 'bg-white text-[#092035] shadow-sm'
                    : 'text-[#52687c] hover:text-[#092035]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {authError && (
            <p className="mb-4 rounded-lg bg-[#fee2e2] px-3 py-2 text-xs leading-relaxed font-medium text-[#991b1b]">
              {authError}
            </p>
          )}
          {authSuccess && (
            <p className="mb-4 rounded-lg bg-[#f0fdf4] px-3 py-2 text-xs leading-relaxed font-medium text-[#166534]">
              {authSuccess}
            </p>
          )}

          <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
            {authMode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Full Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="e.g. Paul Mwaura"
                  autoComplete="name"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#092035]">
                Email Address
              </label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
              />
            </div>

            {authMode !== 'reset' && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#092035]">Password</label>
                  {authMode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('reset');
                        setAuthError(null);
                        setAuthSuccess(null);
                      }}
                      className="cursor-pointer text-[11.5px] font-semibold text-[#143656] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={authMode === 'signup' ? 6 : undefined}
                  value={passInput}
                  onChange={(e) => setPassInput(e.target.value)}
                  autoComplete={
                    authMode === 'signup' ? 'new-password' : 'current-password'
                  }
                  placeholder={
                    authMode === 'signup' ? 'At least 6 characters' : 'Enter password'
                  }
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
            )}

            {authMode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#092035]">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassInput}
                  onChange={(e) => setConfirmPassInput(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter password"
                  className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] px-3.5 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white transition-colors hover:bg-[#143656] disabled:opacity-65"
            >
              {authSubmitting
                ? 'Please wait…'
                : authMode === 'signup'
                  ? 'Create Account'
                  : authMode === 'reset'
                    ? 'Send Password Reset Email'
                    : 'Sign In'}
            </button>
          </form>

          <p className="mt-5 text-center text-[11.5px] leading-relaxed text-[#647b91]">
            Accounts and passwords are stored permanently in the cloud so they never reset
            when the server restarts.
          </p>
        </div>
      </div>
    );
  }

  // ==================== EMAIL VERIFICATION GATE ====================
  if (!user.emailVerified) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#edf3f9] px-4 py-10 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-[#dce6f0] bg-white p-6 text-center shadow-[0_12px_32px_rgba(9,32,53,0.08)] sm:p-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#e5eef7] text-[#092035]">
            <MailCheck className="h-6 w-6" />
          </div>
          <h1 className="mb-2 text-xl font-bold text-[#092035]">Verify Your Email</h1>
          <p className="mb-5 text-sm leading-relaxed text-[#52687c]">
            Before entering the RushModa admin dashboard, please open the verification link
            sent to <strong className="text-[#092035]">{user.email}</strong>.
          </p>

          {authError && (
            <p className="mb-4 rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
              {authError}
            </p>
          )}
          {authSuccess && (
            <p className="mb-4 rounded-lg bg-[#f0fdf4] px-3 py-2 text-xs font-medium text-[#166534]">
              {authSuccess}
            </p>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={verificationBusy}
              onClick={handleRecheckVerification}
              className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white hover:bg-[#143656] disabled:opacity-65"
            >
              {verificationBusy ? 'Checking…' : "I've Verified — Recheck"}
            </button>
            <button
              type="button"
              disabled={verificationBusy}
              onClick={handleResendVerification}
              className="h-10 w-full cursor-pointer rounded-lg border border-[#cbd9e8] bg-white text-sm font-semibold text-[#092035] hover:bg-[#f4f7fb] disabled:opacity-65"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="h-10 w-full cursor-pointer rounded-lg text-xs font-semibold text-[#52687c] hover:text-[#092035]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==================== UNAUTHORIZED EMAIL GATE ====================
  if (!isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#edf3f9] px-4 py-10 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-[#dce6f0] bg-white p-6 text-center shadow-[0_12px_32px_rgba(9,32,53,0.08)] sm:p-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#fef2f2] text-[#991b1b]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mb-2 text-xl font-bold text-[#092035]">Access Restricted</h1>
          <p className="mb-5 text-sm leading-relaxed text-[#52687c]">
            You are signed in as <strong className="text-[#092035]">{user.email}</strong>,
            which is not listed as an admin yet. Ask the store owner ({OWNER_ADMIN_EMAIL})
            or an existing admin to add this email under the <strong>Admins</strong> tab.
          </p>
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void checkAdminRole(user)}
              className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white hover:bg-[#143656]"
            >
              Recheck Access
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="h-10 w-full cursor-pointer rounded-lg border border-[#cbd9e8] bg-white text-sm font-semibold text-[#092035] hover:bg-[#f4f7fb]"
            >
              Sign Out
            </button>
            <button
              type="button"
              onClick={onNavigateStore}
              className="h-10 w-full cursor-pointer rounded-lg text-xs font-semibold text-[#52687c] hover:text-[#092035]"
            >
              Back to Storefront
            </button>
          </div>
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
            {user.email && (
              <span className="hidden max-w-[200px] truncate text-xs text-white/75 md:inline">
                {user.email}
              </span>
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
              onClick={handleSignOut}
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
              ${stats.revenue.toFixed(2)}
            </p>
            <p className="mt-1 text-[11px] text-[#647b91] sm:text-xs">Excluding cancelled</p>
          </div>
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Total Orders</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              {stats.totalOrders}
            </p>
            <p className="mt-1 text-[11px] text-[#647b91] sm:text-xs">All time orders</p>
          </div>
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Pending Orders</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              {stats.pendingOrders}
            </p>
            <p className="mt-1 text-[11px] text-[#647b91] sm:text-xs">Awaiting fulfillment</p>
          </div>
          <div className="rounded-xl border border-[#dce6f0] bg-white p-4 sm:p-5">
            <p className="mb-1 text-xs font-medium text-[#52687c] sm:mb-1.5">Active Products</p>
            <p className="font-mono text-xl font-bold text-[#092035] tabular-nums sm:text-2xl">
              {stats.totalProducts}
            </p>
            <p
              className={`mt-1 text-[11px] sm:text-xs ${
                stats.lowStock > 0 ? 'font-semibold text-[#b45309]' : 'text-[#647b91]'
              }`}
            >
              {stats.lowStock} low stock (≤10)
            </p>
          </div>
        </section>

        {/* TABS */}
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#e0eaf4] p-1">
            {(
              [
                ['products', 'Products Inventory'],
                [
                  'orders',
                  stats.pendingOrders > 0
                    ? `Customer Orders (${stats.pendingOrders})`
                    : 'Customer Orders',
                ],
                ['coas', 'Certificates of Analysis'],
                ['images', 'Storefront Images'],
                ['contact', 'Contact'],
                ['content', 'Site Content'],
                ['admins', 'Admins'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`cursor-pointer rounded-md px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${
                  activeTab === tabId
                    ? 'bg-white text-[#092035] shadow-sm'
                    : 'text-[#496075] hover:text-[#092035]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadDashboard()}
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
                  placeholder="Filter products..."
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-3 pl-9 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:h-9 sm:text-sm"
                />
              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={() => setPdfModalOpen(true)}
                  className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#092035]/20 bg-white px-4 text-sm font-semibold text-[#092035] whitespace-nowrap hover:bg-[#edf3f9] sm:h-9 sm:w-auto"
                >
                  <FileUp className="h-4 w-4" />
                  <span>Import PDF</span>
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-4 text-sm font-semibold text-white whitespace-nowrap hover:bg-[#143656] sm:h-9 sm:w-auto"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add New Product</span>
                </button>
              </div>
            </div>

            {missingImageProducts.length > 0 && (
              <div className="border-b border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-xs leading-relaxed text-[#92400e] sm:px-5">
                <strong className="font-semibold">
                  {missingImageProducts.length}{' '}
                  {missingImageProducts.length === 1 ? 'product has a' : 'products have'}{' '}
                  missing photo
                </strong>{' '}
                (from older temporary server uploads that were cleared on restart). Open any
                flagged product to re-upload — all new image uploads are now saved permanently
                to the cloud and will survive reloads and redeployments.
              </div>
            )}

            {!dataLoading && products.length === 0 && (
              <div className="flex flex-col items-center justify-between gap-3 border-b border-[#e4ecf4] bg-[#f4f8fc] px-4 py-4 sm:flex-row sm:px-5">
                <p className="text-sm text-[#364f66]">
                  Your cloud catalog is empty. Add your own products above, or optionally
                  insert 6 sample products into your database (fully editable and removable).
                </p>
                <button
                  type="button"
                  disabled={seedingCatalog}
                  onClick={handleSeedStarter}
                  className="h-10 w-full shrink-0 cursor-pointer rounded-lg border border-[#092035]/20 bg-white px-4 text-xs font-semibold text-[#092035] whitespace-nowrap hover:bg-[#edf3f9] disabled:opacity-60 sm:h-9 sm:w-auto"
                >
                  {seedingCatalog ? 'Adding…' : 'Add 6 Sample Products'}
                </button>
              </div>
            )}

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
                  No products found. Add a product to populate the storefront.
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
                          onImageError={() =>
                            setBrokenProductImages((prev) =>
                              prev[p.id] ? prev : { ...prev, [p.id]: true },
                            )
                          }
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
                        {p.image_url && brokenProductImages[p.id] && (
                          <p className="mt-0.5 text-[11px] font-semibold text-[#b45309]">
                            Missing photo — tap Edit to re-upload
                          </p>
                        )}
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
                    <th className="px-5 py-3">Product</th>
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
                        No products found. Add a product to populate the storefront.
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
                                onImageError={() =>
                                  setBrokenProductImages((prev) =>
                                    prev[p.id] ? prev : { ...prev, [p.id]: true },
                                  )
                                }
                              />
                              <span className="absolute inset-0 flex items-center justify-center bg-[#092035]/55 text-white opacity-0 transition-opacity group-hover:opacity-100">
                                <Camera className="h-3.5 w-3.5" />
                              </span>
                            </button>
                            <div className="min-w-0">
                              <span className="block font-semibold text-[#092035]">
                                {p.name}
                              </span>
                              {p.image_url && brokenProductImages[p.id] && (
                                <span className="block text-[11px] font-semibold text-[#b45309]">
                                  Missing photo — click to re-upload
                                </span>
                              )}
                            </div>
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
            <div className="flex flex-col gap-3 border-b border-[#e4ecf4] p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
              <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-wrap">
                {STATUS_FILTERS.map((st) => {
                  const active = orderFilter === st;
                  const count =
                    st === 'All'
                      ? orders.length
                      : orders.filter((o) => o.status === st).length;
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
                      {count > 0 ? ` (${count})` : ''}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#647b91]" />
                <input
                  type="text"
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  placeholder="Search order # or customer..."
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-3 pl-9 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:h-9 sm:text-sm"
                />
              </div>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[#edf2f7] md:hidden">
              {filteredOrders.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-[#52687c]">
                  {orderQuery.trim()
                    ? `No orders match "${orderQuery.trim()}".`
                    : orderFilter === 'All'
                      ? 'No customer orders have been placed yet.'
                      : `No ${orderFilter.toLowerCase()} orders found.`}
                </p>
              ) : (
                filteredOrders.map((order) => {
                  const safeMailto = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                    order.customer_email.trim(),
                  )
                    ? `mailto:${order.customer_email.trim()}`
                    : null;
                  const safeTel = buildTelUrl(order.customer_phone);

                  return (
                    <div key={order.id} className="space-y-3 p-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-[#092035] tabular-nums">
                          Order #{order.orderNumber}
                        </span>
                        <span className="font-mono text-[11px] text-[#52687c] tabular-nums">
                          {new Date(order.created_at).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                      </div>
                      <div className="space-y-1 text-xs">
                        <p className="text-sm font-semibold text-[#092035]">
                          {order.customer_name}
                        </p>
                        {safeMailto ? (
                          <a
                            href={safeMailto}
                            className="flex items-center gap-1.5 break-all text-[#3b5268] hover:text-[#092035] hover:underline"
                          >
                            <Mail className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                            <span>{order.customer_email}</span>
                          </a>
                        ) : (
                          <p className="flex items-center gap-1.5 break-all text-[#3b5268]">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                            <span>{order.customer_email}</span>
                          </p>
                        )}
                        {safeTel ? (
                          <a
                            href={safeTel}
                            className="flex items-center gap-1.5 font-mono text-[#3b5268] hover:text-[#092035] hover:underline"
                          >
                            <Phone className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                            <span>{order.customer_phone}</span>
                          </a>
                        ) : (
                          <p className="flex items-center gap-1.5 font-mono text-[#3b5268]">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                            <span>{order.customer_phone}</span>
                          </p>
                        )}
                        <p className="flex items-start gap-1.5 text-[#52687c]">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                          <span>{order.shipping_address}</span>
                        </p>
                      </div>
                      <div className="space-y-1 rounded-lg bg-[#f8fbff] px-3 py-2 text-xs leading-relaxed text-[#0c2338]">
                        {order.items.map((item, idx) => (
                          <div
                            key={item.id || `${order.id}-${idx}`}
                            className="flex items-baseline justify-between gap-2"
                          >
                            <span>
                              <span className="font-mono font-semibold tabular-nums">
                                {item.quantity}×
                              </span>{' '}
                              {item.productName}{' '}
                              <span className="font-mono text-[11px] text-[#647b91] tabular-nums">
                                (${Number(item.unitPrice).toFixed(2)})
                              </span>
                            </span>
                            <span className="shrink-0 font-mono font-medium tabular-nums">
                              ${(item.quantity * Number(item.unitPrice)).toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="font-mono text-sm font-bold text-[#092035] tabular-nums">
                          Total: ${Number(order.total_amount).toFixed(2)}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopyOrder(order)}
                            aria-label={`Copy summary for order ${order.orderNumber}`}
                            className="flex h-10 cursor-pointer items-center gap-1 rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copy</span>
                          </button>
                          {activeSalesReps.length > 0 ? (
                            <div className="flex items-center gap-1">
                              <select
                                aria-label={`Assign Telegram sales rep for order ${order.orderNumber}`}
                                value={orderRepChoices[order.id] || activeSalesReps[0].id}
                                onChange={(e) =>
                                  setOrderRepChoices((prev) => ({
                                    ...prev,
                                    [order.id]: e.target.value,
                                  }))
                                }
                                className="h-10 max-w-[130px] cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-2 text-xs font-medium text-[#092035] focus:border-[#143656] focus:outline-none"
                              >
                                {activeSalesReps.map((rep) => (
                                  <option key={rep.id} value={rep.id}>
                                    {rep.name || rep.chat_id}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={forwardingOrderId === order.id}
                                onClick={() =>
                                  void handleForwardOrderToRep(
                                    order,
                                    orderRepChoices[order.id] || activeSalesReps[0].id,
                                  )
                                }
                                aria-label={`Send order ${order.orderNumber} to selected Telegram rep`}
                                className="flex h-10 cursor-pointer items-center gap-1 rounded-lg bg-[#0284c7] px-2.5 text-xs font-semibold text-white hover:bg-[#0369a1] disabled:opacity-60"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>{forwardingOrderId === order.id ? 'Sending…' : 'Send'}</span>
                              </button>
                            </div>
                          ) : (
                            (() => {
                              const tgUrl = buildTelegramUrl(
                                savedContent.telegram_contact,
                                buildOrderMessage(order),
                              );
                              return tgUrl ? (
                                <a
                                  href={tgUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Send order ${order.orderNumber} to Telegram`}
                                  className="flex h-10 items-center gap-1 rounded-lg bg-[#0284c7] px-2.5 text-xs font-semibold text-white hover:bg-[#0369a1]"
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  <span>Telegram</span>
                                </a>
                              ) : null;
                            })()
                          )}
                          <select
                            aria-label={`Update status for order ${order.orderNumber}`}
                            value={order.status}
                            onChange={(e) =>
                              void handleOrderStatus(order, e.target.value as OrderStatus)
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
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#e4ecf4] bg-[#f8fbff] text-xs font-semibold text-[#52687c]">
                    <th className="px-5 py-3">Order</th>
                    <th className="px-4 py-3">Customer Details</th>
                    <th className="px-4 py-3">Ordered Items</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Placed</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#edf2f7]">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-sm text-[#52687c]">
                        {orderQuery.trim()
                          ? `No orders match "${orderQuery.trim()}".`
                          : orderFilter === 'All'
                            ? 'No customer orders have been placed yet.'
                            : `No ${orderFilter.toLowerCase()} orders found.`}
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => {
                      const safeMailto = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                        order.customer_email.trim(),
                      )
                        ? `mailto:${order.customer_email.trim()}`
                        : null;
                      const safeTel = buildTelUrl(order.customer_phone);

                      return (
                        <tr key={order.id} className="align-top hover:bg-[#f8fbff]">
                          <td className="px-5 py-3.5 font-mono font-semibold text-[#092035] tabular-nums">
                            #{order.orderNumber}
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-[#092035]">
                              {order.customer_name}
                            </p>
                            <div className="mt-1 space-y-0.5 text-xs">
                              {safeMailto ? (
                                <a
                                  href={safeMailto}
                                  className="flex items-center gap-1.5 text-[#3b5268] hover:text-[#092035] hover:underline"
                                >
                                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                                  <span>{order.customer_email}</span>
                                </a>
                              ) : (
                                <p className="flex items-center gap-1.5 text-[#3b5268]">
                                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                                  <span>{order.customer_email}</span>
                                </p>
                              )}
                              {safeTel ? (
                                <a
                                  href={safeTel}
                                  className="flex items-center gap-1.5 font-mono text-[#3b5268] hover:text-[#092035] hover:underline"
                                >
                                  <Phone className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                                  <span>{order.customer_phone}</span>
                                </a>
                              ) : (
                                <p className="flex items-center gap-1.5 font-mono text-[#3b5268]">
                                  <Phone className="h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                                  <span>{order.customer_phone}</span>
                                </p>
                              )}
                              <p className="flex items-start gap-1.5 text-[#52687c]">
                                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#647b91]" />
                                <span>{order.shipping_address}</span>
                              </p>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs leading-relaxed text-[#0c2338]">
                            <div className="space-y-1">
                              {order.items.map((item, idx) => (
                                <div
                                  key={item.id || `${order.id}-${idx}`}
                                  className="flex items-baseline justify-between gap-4"
                                >
                                  <span>
                                    <span className="font-mono font-semibold tabular-nums">
                                      {item.quantity}×
                                    </span>{' '}
                                    {item.productName}{' '}
                                    <span className="font-mono text-[11px] text-[#647b91] tabular-nums">
                                      (${Number(item.unitPrice).toFixed(2)})
                                    </span>
                                  </span>
                                  <span className="shrink-0 font-mono text-[#3b5268] tabular-nums">
                                    ${(item.quantity * Number(item.unitPrice)).toFixed(2)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-semibold text-[#092035] tabular-nums">
                            ${Number(order.total_amount).toFixed(2)}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs whitespace-nowrap text-[#52687c] tabular-nums">
                            {new Date(order.created_at).toLocaleString([], {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label={`Update status for order ${order.orderNumber}`}
                                value={order.status}
                                onChange={(e) =>
                                  void handleOrderStatus(order, e.target.value as OrderStatus)
                                }
                                className="h-9 cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-2.5 text-xs font-semibold text-[#092035] focus:border-[#143656] focus:outline-none"
                              >
                                {ORDER_STATUSES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => void handleCopyOrder(order)}
                                title="Copy exact order summary"
                                aria-label={`Copy summary for order ${order.orderNumber}`}
                                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#cbd9e8] bg-white text-[#3b5268] hover:bg-[#edf3f9] hover:text-[#092035]"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              {activeSalesReps.length > 0 ? (
                                <>
                                  <select
                                    aria-label={`Select Telegram rep for order ${order.orderNumber}`}
                                    value={orderRepChoices[order.id] || activeSalesReps[0].id}
                                    onChange={(e) =>
                                      setOrderRepChoices((prev) => ({
                                        ...prev,
                                        [order.id]: e.target.value,
                                      }))
                                    }
                                    className="h-9 max-w-[115px] cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-2 text-xs font-medium text-[#092035] focus:border-[#143656] focus:outline-none"
                                  >
                                    {activeSalesReps.map((rep) => (
                                      <option key={rep.id} value={rep.id}>
                                        {rep.name || rep.chat_id}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={forwardingOrderId === order.id}
                                    onClick={() =>
                                      void handleForwardOrderToRep(
                                        order,
                                        orderRepChoices[order.id] || activeSalesReps[0].id,
                                      )
                                    }
                                    title="Send exact order summary to selected rep on Telegram"
                                    aria-label={`Send order ${order.orderNumber} to selected Telegram rep`}
                                    className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[#0284c7] text-white hover:bg-[#0369a1] disabled:opacity-60"
                                  >
                                    <Send className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              ) : (
                                (() => {
                                  const tgUrl = buildTelegramUrl(
                                    savedContent.telegram_contact,
                                    buildOrderMessage(order),
                                  );
                                  return tgUrl ? (
                                    <a
                                      href={tgUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Send exact order summary on Telegram"
                                      aria-label={`Send order ${order.orderNumber} to Telegram`}
                                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0284c7] text-white hover:bg-[#0369a1]"
                                    >
                                      <Send className="h-3.5 w-3.5" />
                                    </a>
                                  ) : null;
                                })()
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : activeTab === 'coas' ? (
          /* CERTIFICATES OF ANALYSIS TAB */
          <CoaAdminPanel
            coas={coas}
            products={products}
            adminEmail={user.email || ''}
            onNotice={setNotice}
            onError={(msg) => setDataError(msg)}
          />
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
                    onLoad={(e) => {
                      const expected = heroImageDraft || DEFAULT_HERO_IMAGE;
                      if (e.currentTarget.getAttribute('src') === expected) {
                        setBrokenHeroImage(false);
                      }
                    }}
                    onError={(e) => {
                      setBrokenHeroImage(true);
                      if (e.currentTarget.getAttribute('src') !== DEFAULT_HERO_IMAGE) {
                        e.currentTarget.src = DEFAULT_HERO_IMAGE;
                      }
                    }}
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                {brokenHeroImage && (
                  <p className="mb-3 rounded-lg bg-[#fffbeb] px-3 py-2 text-xs font-medium text-[#92400e]">
                    Your previous hero upload could not be loaded (temporary storage was
                    cleared). Re-upload below to save it permanently in the cloud.
                  </p>
                )}
                <ImagePicker
                  value={heroImageDraft}
                  onChange={(url) => {
                    setBrokenHeroImage(false);
                    setHeroImageDraft(url);
                  }}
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
                    onLoad={(e) => {
                      const expected = bannerImageDraft || DEFAULT_LAB_BANNER_IMAGE;
                      if (e.currentTarget.getAttribute('src') === expected) {
                        setBrokenBannerImage(false);
                      }
                    }}
                    onError={(e) => {
                      setBrokenBannerImage(true);
                      if (e.currentTarget.getAttribute('src') !== DEFAULT_LAB_BANNER_IMAGE) {
                        e.currentTarget.src = DEFAULT_LAB_BANNER_IMAGE;
                      }
                    }}
                    className="h-full w-full object-cover object-center"
                  />
                </div>
                {brokenBannerImage && (
                  <p className="mb-3 rounded-lg bg-[#fffbeb] px-3 py-2 text-xs font-medium text-[#92400e]">
                    Your previous banner upload could not be loaded (temporary storage was
                    cleared). Re-upload below to save it permanently in the cloud.
                  </p>
                )}
                <ImagePicker
                  value={bannerImageDraft}
                  onChange={(url) => {
                    setBrokenBannerImage(false);
                    setBannerImageDraft(url);
                  }}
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
            adminEmail={user.email || ''}
            onChange={setContentDraft}
            onSave={handleSaveSiteContent}
            onPersist={handlePersistSiteContent}
            authFetch={mediaFetch}
            saving={savingContent}
            dirty={contactDirty}
          />
        ) : activeTab === 'content' ? (
          /* SITE CONTENT TAB */
          <SiteContentEditor
            value={contentDraft}
            onChange={setContentDraft}
            onSave={handleSaveSiteContent}
            saving={savingContent}
            dirty={contentDirty}
          />
        ) : (
          /* ADMINS TAB */
          <AdminTeamPanel
            admins={admins}
            currentEmail={user.email || ''}
            onChanged={async (msg) => {
              setNotice(msg);
              const nextAdmins = await listAdmins();
              setAdmins(nextAdmins);
            }}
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
                {productForm.id !== null ? 'Edit Product' : 'Add New Product'}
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
                  {productForm.name || 'Product Name'}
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
                  Product Name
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
            <h2 className="mb-2 text-lg font-bold text-[#092035]">Delete Product?</h2>
            <p className="mb-5 text-sm leading-relaxed text-[#52687c]">
              Remove <strong className="text-[#092035]">{deleteTarget.name}</strong> from the
              live storefront? Past orders referencing this product will remain intact.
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
      <PdfImportModal
        open={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
        authFetch={mediaFetch}
        onImported={(count) => {
          setPdfModalOpen(false);
          setNotice(
            `Imported ${count} ${count === 1 ? 'product' : 'products'} to your cloud catalog.`,
          );
        }}
      />
    </div>
  );
}
