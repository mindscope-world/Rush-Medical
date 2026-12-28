import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Menu,
  MessageCircle,
  Minus,
  Phone,
  Plus,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CartItem,
  CertificateOfAnalysis,
  OrderReceipt,
  Product,
} from '../types.ts';
import { BottleVisual } from './BottleVisual.tsx';
import {
  buildTelUrl,
  buildTelegramUrl,
  buildWhatsAppUrl,
  DEFAULT_SITE_CONTENT,
  formatDraftCartMessage,
  formatOrderSummaryMessage,
  formatOrderTimestamp,
  normalizeSiteContent,
  type SiteContent,
} from '../lib/siteContent.ts';
import {
  createCustomerOrder,
  DEFAULT_HERO_IMAGE,
  DEFAULT_LAB_BANNER_IMAGE,
  fetchProducts as loadProductsFromDb,
  fetchStoreSettings,
  subscribeCoas,
  subscribeProducts,
} from '../lib/storeService.ts';

const STORE_TABS = ['Products', 'Certificate of Analysis'] as const;
type StoreTab = (typeof STORE_TABS)[number];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface StorefrontProps {
  onNavigateAdmin: () => void;
}

export function Storefront({ onNavigateAdmin }: StorefrontProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [heroImage, setHeroImage] = useState(DEFAULT_HERO_IMAGE);
  const [labBannerImage, setLabBannerImage] = useState(DEFAULT_LAB_BANNER_IMAGE);
  const [content, setContent] = useState<SiteContent>(DEFAULT_SITE_CONTENT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StoreTab>('Products');

  // Certificate of Analysis state
  const [coas, setCoas] = useState<CertificateOfAnalysis[]>([]);
  const [coasLoading, setCoasLoading] = useState(true);
  const [coaQuery, setCoaQuery] = useState('');
  const [previewCoa, setPreviewCoa] = useState<CertificateOfAnalysis | null>(null);

  const [cart, setCart] = useState<CartItem[]>([]);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Checkout state
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [telegramAutoSent, setTelegramAutoSent] = useState(false);
  const [telegramRecipients, setTelegramRecipients] = useState<string[]>([]);
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [selectedSalesRepId, setSelectedSalesRepId] = useState('');

  async function fetchProducts() {
    try {
      setLoadError(null);
      const data = await loadProductsFromDb();
      setProducts(data);
    } catch {
      setLoadError('Unable to load products right now.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const unsubscribeProds = subscribeProducts(
      (data) => {
        setProducts(data);
        setLoadError(null);
        setLoading(false);
      },
      () => {
        setLoadError('Unable to load products right now.');
        setLoading(false);
      },
    );
    const unsubscribeCoas = subscribeCoas(
      (data) => {
        setCoas(data);
        setCoasLoading(false);
      },
      () => {
        setCoasLoading(false);
      },
    );
    fetchStoreSettings()
      .then((data) => {
        if (data.hero_image_url) setHeroImage(data.hero_image_url);
        if (data.lab_banner_image_url) setLabBannerImage(data.lab_banner_image_url);
        const normalized = normalizeSiteContent(data.content);
        setContent(normalized);
        document.title = `${normalized.site_name} — Premium Products`;
      })
      .catch(() => {
        // Keep defaults if settings cannot be fetched
      });
    return () => {
      unsubscribeProds();
      unsubscribeCoas();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setCartOpen(false);
        setSearchOpen(false);
        setMobileMenuOpen(false);
        setPreviewCoa(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.name} ${p.sub} ${p.badge} ${p.label}`.toLowerCase().includes(q),
    );
  }, [products, searchQuery]);

  const filteredCoas = useMemo(() => {
    const q = coaQuery.trim().toLowerCase();
    if (!q) return coas;
    return coas.filter((c) =>
      `${c.title} ${c.productName} ${c.batchNumber} ${c.labName} ${c.fileName}`
        .toLowerCase()
        .includes(q),
    );
  }, [coas, coaQuery]);

  const cartCount = useMemo(() => cart.reduce((sum, i) => sum + i.qty, 0), [cart]);
  const cartSubtotal = useMemo(
    () => cart.reduce((sum, i) => sum + i.qty * i.price, 0),
    [cart],
  );
  const freeShippingThreshold = content.free_shipping_threshold;
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - cartSubtotal);

  const generalMessage = `Hi ${content.site_name}, I would like to buy from your store.`;
  const cartMessage = useMemo(() => {
    if (cart.length === 0) return generalMessage;
    return formatDraftCartMessage({
      siteName: content.site_name,
      items: cart.map((i) => ({ name: i.name, price: i.price, qty: i.qty })),
      subtotal: cartSubtotal,
      customerName,
      customerEmail,
      customerPhone,
      shippingAddress,
    });
  }, [
    cart,
    cartSubtotal,
    content.site_name,
    customerEmail,
    customerName,
    customerPhone,
    generalMessage,
    shippingAddress,
  ]);

  const receiptMessage = useMemo(() => {
    if (!receipt) return '';
    return formatOrderSummaryMessage(receipt, content.site_name);
  }, [receipt, content.site_name]);

  const activeSalesReps = useMemo(
    () =>
      (content.telegram_sales_reps || []).filter(
        (r) => r.active && r.telegram_connected,
      ),
    [content.telegram_sales_reps],
  );
  const effectiveSelectedRep = useMemo(() => {
    if (content.telegram_routing_mode !== 'customer_choice') return null;
    if (activeSalesReps.length === 0) return null;
    return (
      activeSalesReps.find((r) => r.id === selectedSalesRepId) || activeSalesReps[0]
    );
  }, [activeSalesReps, content.telegram_routing_mode, selectedSalesRepId]);

  const activeCartTelegramTarget =
    effectiveSelectedRep?.telegram_contact || content.telegram_contact;
  const activeCartWhatsAppTarget =
    effectiveSelectedRep?.whatsapp_number || content.whatsapp_number;

  const contactTelUrl = buildTelUrl(content.contact_phone);
  const contactWhatsAppUrl = buildWhatsAppUrl(content.whatsapp_number, generalMessage);
  const contactTelegramUrl = buildTelegramUrl(content.telegram_contact, generalMessage);
  const cartWhatsAppUrl = buildWhatsAppUrl(activeCartWhatsAppTarget, cartMessage);
  const cartTelegramUrl = buildTelegramUrl(activeCartTelegramTarget, cartMessage);
  const receiptWhatsAppUrl = receipt
    ? buildWhatsAppUrl(
        receipt.assignedRepWhatsApp || content.whatsapp_number,
        receiptMessage,
      )
    : null;
  const receiptTelegramUrl = receipt
    ? buildTelegramUrl(
        receipt.assignedRepTelegram || content.telegram_contact,
        receiptMessage,
      )
    : null;

  function addToCart(product: Product) {
    if (product.stock <= 0) return;
    let blocked = false;

    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        if (existing.qty >= product.stock) {
          blocked = true;
          return prev;
        }
        return prev.map((i) =>
          i.productId === product.id ? { ...i, qty: i.qty + 1 } : i,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: Number(product.price),
          qty: 1,
          label: product.label,
          cap_color: product.cap_color,
          image_url: product.image_url,
        },
      ];
    });

    if (blocked) {
      setToast(`Only ${product.stock} available for ${product.name}.`);
      return;
    }

    setReceipt(null);
    setAddedId(product.id);
    window.setTimeout(() => {
      setAddedId((curr) => (curr === product.id ? null : curr));
    }, 900);
  }

  function updateCartQty(productId: string, delta: number) {
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.qty + delta;
          if (nextQty <= 0) return null;
          if (prod && nextQty > prod.stock) {
            setToast(`Only ${prod.stock} available for ${prod.name}.`);
            return item;
          }
          return { ...item, qty: nextQty };
        })
        .filter((i): i is CartItem => i !== null),
    );
  }

  function removeCartItem(productId: string) {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }

  async function handleCheckout(e: FormEvent) {
    e.preventDefault();
    setCheckoutError(null);
    if (cart.length === 0) {
      setCheckoutError('Add at least one product to your cart before checking out.');
      return;
    }

    setSubmittingOrder(true);
    try {
      const createdReceipt = await createCustomerOrder({
        customerName,
        customerEmail,
        customerPhone,
        shippingAddress,
        items: cart.map((i) => ({
          productId: i.productId,
          productName: i.name,
          unitPrice: i.price,
          quantity: i.qty,
        })),
      });

      const chosenRep = effectiveSelectedRep;
      const receiptWithRep: OrderReceipt = {
        ...createdReceipt,
        assignedRepId: chosenRep?.id,
        assignedRepName: chosenRep?.name || undefined,
        assignedRepTelegram: chosenRep?.telegram_contact || undefined,
        assignedRepWhatsApp: chosenRep?.whatsapp_number || undefined,
      };

      setReceipt(receiptWithRep);
      setTelegramAutoSent(false);
      setTelegramRecipients([]);
      setCopiedReceipt(false);
      setCart([]);
      setCustomerName('');
      setCustomerEmail('');
      setCustomerPhone('');
      setShippingAddress('');

      // Non-blocking optional server-side Telegram bot auto-forward (server resolves chat_id safely)
      fetch('/api/orders/notify-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...receiptWithRep,
          salesRepId: chosenRep?.id || '',
          siteName: content.site_name,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json()) as {
            sent?: boolean;
            recipients?: string[];
          };
          if (data.sent) {
            setTelegramAutoSent(true);
            if (Array.isArray(data.recipients)) {
              setTelegramRecipients(data.recipients);
            }
          }
        })
        .catch(() => {
          // Direct Telegram button remains available on the receipt
        });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.startsWith('{')) {
        try {
          const parsed = JSON.parse(message) as { error?: string };
          const raw = String(parsed.error || '').toLowerCase();
          if (raw.includes('offline') || raw.includes('network') || raw.includes('unavailable')) {
            setCheckoutError('Unable to reach the store right now. Check your connection and try again.');
          } else {
            setCheckoutError('Unable to place your order right now. Please verify your details and try again.');
          }
        } catch {
          setCheckoutError('Unable to place your order right now. Please try again.');
        }
      } else {
        setCheckoutError(message || 'Unable to place order.');
      }
    } finally {
      setSubmittingOrder(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#edf3f9] text-[#0c2338]">
      {/* TOP BAR CONTRACT: 3 clean zones, single line, zero pills */}
      <header className="sticky top-0 z-30 border-b border-[#092035]/8 bg-[#edf3f9]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={() => setMobileMenuOpen(false)}
            className="flex min-w-0 shrink-0 items-center gap-2 text-[16px] font-bold tracking-tight text-[#092035] whitespace-nowrap sm:gap-2.5 sm:text-[17px]"
          >
            <svg width="24" height="24" viewBox="0 0 36 36" fill="none" aria-hidden="true" className="shrink-0 sm:h-[26px] sm:w-[26px]">
              <path
                d="M9 9L27 27M27 9L9 27"
                stroke="#092035"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <circle cx="9" cy="9" r="3.2" fill="#edf3f9" stroke="#092035" strokeWidth="2.2" />
              <circle cx="27" cy="9" r="3.2" fill="#edf3f9" stroke="#092035" strokeWidth="2.2" />
              <circle cx="9" cy="27" r="3.2" fill="#edf3f9" stroke="#092035" strokeWidth="2.2" />
              <circle cx="27" cy="27" r="3.2" fill="#edf3f9" stroke="#092035" strokeWidth="2.2" />
            </svg>
            <span className="truncate">{content.site_name}</span>
          </a>

          {/* Zone 2: Clean typographic nav links */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-6 text-sm font-medium text-[#3b5268] md:flex lg:gap-7"
          >
            <a
              href="#top"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#092035] hover:underline underline-offset-4"
            >
              Home
            </a>
            <a
              href="#products"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#092035] hover:underline underline-offset-4"
            >
              Products
            </a>
            <a
              href="#science"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#092035] hover:underline underline-offset-4"
            >
              Science
            </a>
            <a
              href="#faq"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[#092035] hover:underline underline-offset-4"
            >
              FAQ
            </a>
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="shrink-0 cursor-pointer whitespace-nowrap transition-colors hover:text-[#092035] hover:underline underline-offset-4"
            >
              Admin
            </button>
          </nav>

          {/* Zone 3: Search trigger + Primary Cart action + Mobile menu button */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setSearchOpen(true);
              }}
              aria-label="Search products"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#092035] transition-colors hover:bg-[#092035]/8"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setCheckoutError(null);
                setCartOpen(true);
              }}
              className="flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#092035] px-3 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#143656] sm:gap-2 sm:px-4"
            >
              <ShoppingBag className="h-4 w-4 shrink-0" />
              <span className="hidden sm:inline">Cart</span>
              <span className="font-mono text-xs tabular-nums text-white/90">
                ({cartCount})
              </span>
            </button>
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#092035] transition-colors hover:bg-[#092035]/8 md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile"
            className="border-t border-[#092035]/8 bg-[#edf3f9] px-4 py-3 shadow-sm md:hidden"
          >
            <div className="mx-auto flex max-w-6xl flex-col gap-1">
              <a
                href="#top"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#092035] hover:bg-white/75"
              >
                Home
              </a>
              <a
                href="#products"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#092035] hover:bg-white/75"
              >
                Products
              </a>
              <a
                href="#science"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#092035] hover:bg-white/75"
              >
                Science
              </a>
              <a
                href="#faq"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold text-[#092035] hover:bg-white/75"
              >
                FAQ
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigateAdmin();
                }}
                className="mt-1 flex h-11 cursor-pointer items-center justify-center rounded-lg border border-[#092035]/15 bg-white px-3 text-sm font-semibold text-[#092035] hover:bg-[#e5eef7]"
              >
                Admin Portal
              </button>
            </div>
          </nav>
        )}
      </header>

      {/* HERO SECTION */}
      <section id="top" className="hero-backdrop border-b border-[#dce6f0]">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-stretch gap-7 px-4 py-10 sm:gap-9 sm:px-6 sm:py-14 lg:grid-cols-12 lg:gap-10 lg:py-20">
          <div className="flex flex-col justify-center lg:col-span-5">
            {content.hero_kicker && (
              <p className="mb-2.5 text-xs font-medium text-[#3b5268] sm:mb-3 sm:text-sm">
                {content.hero_kicker}
              </p>
            )}
            <h1 className="mb-4 text-[clamp(2.1rem,6vw,3.75rem)] leading-[1.06] tracking-[-0.025em] text-[#092035] [text-wrap:balance] sm:mb-5">
              <span className="block font-normal">{content.hero_title_line1}</span>
              {content.hero_title_line2 && (
                <span className="block font-extrabold">{content.hero_title_line2}</span>
              )}
            </h1>
            <p className="mb-6 max-w-md text-[15px] leading-relaxed text-[#364f66] sm:mb-8 sm:text-[15.5px]">
              {content.hero_description}
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
              <a
                href="#products"
                className="inline-flex h-11 w-full shrink-0 items-center justify-center rounded-lg bg-[#092035] px-6 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#143656] sm:w-auto"
              >
                {content.hero_cta_label}
              </a>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="relative h-full overflow-hidden rounded-2xl border border-white/80 bg-[#d8e5f2] shadow-[0_18px_40px_rgba(9,32,53,0.1)]">
              <img
                src={heroImage}
                alt="Three RushModa frosted glass bottles arranged on cool stone pedestals"
                referrerPolicy="no-referrer"
                onError={() => {
                  if (heroImage !== DEFAULT_HERO_IMAGE) setHeroImage(DEFAULT_HERO_IMAGE);
                }}
                className="aspect-[4/3] h-full w-full object-cover object-center"
              />
            </div>
          </div>
        </div>
      </section>

      {/* TRUST STRIP */}
      <div className="bg-[#092035] text-[#e6eff8]">
        <div
          className="mx-auto grid max-w-6xl grid-cols-2 gap-x-4 gap-y-2.5 px-4 py-3.5 text-center text-xs font-medium sm:gap-x-6 sm:gap-y-3 sm:px-6 sm:py-4 sm:text-sm md:grid-cols-4 md:text-left"
        >
          {content.trust_items.map((item, idx) => (
            <div key={idx} className="flex items-center justify-center md:justify-start">
              {item}
            </div>
          ))}
        </div>
      </div>

      {/* PRODUCTS & CERTIFICATE OF ANALYSIS */}
      <section id="products" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:mb-10 md:flex-row md:items-end md:gap-5">
          <div>
            <p className="mb-1.5 text-xs font-medium text-[#52687c] sm:text-sm">
              {activeTab === 'Certificate of Analysis'
                ? 'Third-Party Lab Verification'
                : content.products_eyebrow || 'Shop the Collection'}
            </p>
            <h2 className="text-[clamp(1.55rem,3vw,2.25rem)] font-normal tracking-[-0.02em] text-[#092035] [text-wrap:balance]">
              {activeTab === 'Certificate of Analysis' ? (
                <>
                  Certificate of <strong className="font-extrabold">Analysis</strong>
                </>
              ) : (
                <>
                  {content.products_title_prefix}{' '}
                  {content.products_title_accent && (
                    <strong className="font-extrabold">{content.products_title_accent}</strong>
                  )}
                </>
              )}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Browse store sections"
            className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#e2ebf4] p-1 sm:w-fit"
          >
            {STORE_TABS.map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab)}
                  className={`shrink-0 cursor-pointer rounded-md px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors sm:text-sm ${
                    active
                      ? 'bg-white text-[#092035] shadow-sm'
                      : 'text-[#496075] hover:text-[#092035]'
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === 'Products' ? (
          loading ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 lg:gap-6">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white p-2.5 sm:p-4"
                >
                  <div className="mb-2.5 aspect-square w-full animate-pulse rounded-lg bg-[#e9f0f7] sm:mb-4 sm:aspect-[4/3]" />
                  <div className="mb-1.5 h-3 w-20 animate-pulse rounded bg-[#e9f0f7] sm:mb-2 sm:w-28" />
                  <div className="mb-1.5 h-4 w-28 animate-pulse rounded bg-[#e9f0f7] sm:mb-2 sm:h-5 sm:w-40" />
                  <div className="mb-3 h-3.5 w-24 animate-pulse rounded bg-[#e9f0f7] sm:mb-5 sm:h-4 sm:w-32" />
                  <div className="h-10 w-full animate-pulse rounded-lg bg-[#e9f0f7]" />
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="rounded-xl border border-[#f0c7c7] bg-white p-8 text-center">
              <p className="mb-4 text-sm text-[#8a1f1f]">{loadError}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  fetchProducts();
                }}
                className="cursor-pointer rounded-lg bg-[#092035] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#143656]"
              >
                Retry
              </button>
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-xl border border-[#dce6f0] bg-white p-10 text-center">
              <p className="mb-3 text-sm text-[#52687c]">
                No products are published in your store catalog yet.
              </p>
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="cursor-pointer rounded-lg bg-[#092035] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#143656]"
              >
                Add Products in Admin
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 lg:gap-6">
              {products.map((product) => {
                const inCartQty =
                  cart.find((c) => c.productId === product.id)?.qty ?? 0;
                const soldOut = product.stock <= 0;
                const maxReached = !soldOut && inCartQty >= product.stock;
                const justAdded = addedId === product.id;

                return (
                  <article
                    key={product.id}
                    className="group flex flex-col overflow-hidden rounded-xl border border-[#dce6f0] bg-white p-2.5 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(9,32,53,0.08)] sm:p-4"
                  >
                    <div className="mb-2.5 aspect-square w-full overflow-hidden rounded-lg bg-[#f4f7fb] sm:mb-4 sm:aspect-[4/3]">
                      <BottleVisual
                        name={product.name}
                        label={product.label}
                        badge={product.badge}
                        capColor={product.cap_color}
                        imageUrl={product.image_url}
                        className="transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>

                    <div className="mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight text-[#52687c] sm:mb-1.5 sm:gap-2 sm:text-xs">
                      <span className="font-medium text-[#143656]">{product.badge}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          soldOut
                            ? 'font-semibold text-[#991b1b]'
                            : product.stock <= 10
                              ? 'font-semibold text-[#b45309]'
                              : ''
                        }
                      >
                        {soldOut ? 'Out of stock' : `${product.stock} in stock`}
                      </span>
                    </div>

                    <div className="mb-0.5 flex flex-col gap-0.5 sm:mb-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                      <h3 className="text-[13.5px] leading-snug font-semibold text-[#092035] sm:text-[16px]">
                        {product.name}
                      </h3>
                      <span className="font-mono text-[13px] font-semibold text-[#092035] tabular-nums sm:text-[15px]">
                        ${Number(product.price).toFixed(2)}
                      </span>
                    </div>

                    <p className="mb-3 text-xs leading-snug text-[#52687c] sm:mb-5 sm:text-sm">
                      {product.sub}
                    </p>

                    <button
                      type="button"
                      disabled={soldOut || maxReached}
                      onClick={() => addToCart(product)}
                      className={`mt-auto flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:bg-[#cbd7e3] disabled:text-[#52687c] sm:gap-2 sm:px-3 sm:text-sm ${
                        justAdded
                          ? 'bg-[#14532d] text-white'
                          : 'bg-[#092035] text-white hover:bg-[#143656]'
                      }`}
                    >
                      {soldOut ? (
                        'Out of Stock'
                      ) : maxReached ? (
                        <>
                          <span className="sm:hidden">Max in Cart</span>
                          <span className="hidden sm:inline">Max Stock in Cart</span>
                        </>
                      ) : justAdded ? (
                        <>
                          <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                          <span className="sm:hidden">Added</span>
                          <span className="hidden sm:inline">Added to cart</span>
                        </>
                      ) : (
                        'Add to cart'
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          )
        ) : (
          /* CERTIFICATE OF ANALYSIS VIEW */
          <div className="space-y-6">
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#dce6f0] bg-white p-4 sm:flex-row sm:items-center sm:px-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#edf3f9] text-[#092035]">
                  <FileCheck2 className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#092035]">
                    Verified Lab Reports
                  </p>
                  <p className="text-xs text-[#52687c]">
                    {coas.length}{' '}
                    {coas.length === 1 ? 'certificate' : 'certificates'} published. View or
                    download any PDF, JPEG, or PNG report below.
                  </p>
                </div>
              </div>
              {coas.length > 0 && (
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#647b91]" />
                  <input
                    type="text"
                    value={coaQuery}
                    onChange={(e) => setCoaQuery(e.target.value)}
                    placeholder="Search product, lot #, or lab..."
                    className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-3 pl-9 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:h-9 sm:text-sm"
                  />
                </div>
              )}
            </div>

            {coasLoading ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
                {[0, 1, 2].map((n) => (
                  <div
                    key={n}
                    className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white p-4"
                  >
                    <div className="mb-4 aspect-[4/3] w-full animate-pulse rounded-lg bg-[#e9f0f7]" />
                    <div className="mb-2 h-3 w-24 animate-pulse rounded bg-[#e9f0f7]" />
                    <div className="mb-2 h-5 w-44 animate-pulse rounded bg-[#e9f0f7]" />
                    <div className="h-10 w-full animate-pulse rounded-lg bg-[#e9f0f7]" />
                  </div>
                ))}
              </div>
            ) : coas.length === 0 ? (
              <div className="rounded-xl border border-[#dce6f0] bg-white px-6 py-12 text-center">
                <FileCheck2 className="mx-auto mb-3 h-9 w-9 text-[#9db0c2]" />
                <h3 className="mb-1 text-base font-semibold text-[#092035]">
                  No Certificates of Analysis published yet
                </h3>
                <p className="mx-auto max-w-md text-sm text-[#52687c]">
                  Lab reports for our products will appear here as soon as they are uploaded.
                </p>
              </div>
            ) : filteredCoas.length === 0 ? (
              <div className="rounded-xl border border-[#dce6f0] bg-white px-6 py-10 text-center">
                <p className="mb-3 text-sm text-[#52687c]">
                  No lab reports match &ldquo;{coaQuery.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setCoaQuery('')}
                  className="cursor-pointer rounded-lg bg-[#092035] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143656]"
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-5">
                {filteredCoas.map((coa) => {
                  const isPdf = coa.mimeType === 'application/pdf';
                  const typeLabel = isPdf
                    ? 'PDF'
                    : coa.mimeType === 'image/png'
                      ? 'PNG'
                      : 'JPEG';
                  return (
                    <article
                      key={coa.id}
                      className="group flex flex-col overflow-hidden rounded-xl border border-[#dce6f0] bg-white p-4 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(9,32,53,0.08)]"
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewCoa(coa)}
                        className="relative mb-4 block aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-lg border border-[#e4ecf4] bg-[#f4f7fb] text-left"
                      >
                        {isPdf ? (
                          <div className="flex h-full w-full flex-col items-center justify-center bg-[#f8fbff] p-4 text-center">
                            <div className="mb-2.5 flex h-14 w-14 items-center justify-center rounded-xl border border-[#fecaca] bg-[#fef2f2] text-[#991b1b]">
                              <FileText className="h-7 w-7" />
                            </div>
                            <span className="font-mono text-xs font-bold tracking-wider text-[#092035]">
                              PDF LAB REPORT
                            </span>
                            <span className="mt-1 line-clamp-1 max-w-full text-[11px] text-[#52687c]">
                              {coa.fileName}
                            </span>
                          </div>
                        ) : (
                          <img
                            src={coa.fileUrl}
                            alt={coa.title}
                            loading="lazy"
                            className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        )}
                      </button>

                      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#52687c]">
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-semibold ${
                            isPdf ? 'text-[#991b1b]' : 'text-[#0369a1]'
                          }`}
                        >
                          {isPdf ? (
                            <FileText className="h-3 w-3" />
                          ) : (
                            <ImageIcon className="h-3 w-3" />
                          )}
                          {typeLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatFileSize(coa.sizeBytes)}
                        </span>
                        {coa.testDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{coa.testDate}</span>
                          </>
                        )}
                      </div>

                      <h3 className="mb-1 text-[15px] leading-snug font-semibold text-[#092035]">
                        {coa.title}
                      </h3>
                      <p className="mb-3 text-xs font-medium text-[#3b5268]">
                        {coa.productName}
                      </p>

                      {(coa.batchNumber || coa.labName) && (
                        <div className="mb-4 space-y-0.5 rounded-lg bg-[#f8fbff] px-3 py-2 text-xs text-[#52687c]">
                          {coa.batchNumber && (
                            <p>
                              Batch / Lot:{' '}
                              <span className="font-mono font-semibold text-[#092035]">
                                {coa.batchNumber}
                              </span>
                            </p>
                          )}
                          {coa.labName && (
                            <p>
                              Lab:{' '}
                              <span className="font-medium text-[#092035]">
                                {coa.labName}
                              </span>
                            </p>
                          )}
                        </div>
                      )}

                      <div className="mt-auto grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewCoa(coa)}
                          className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#092035] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#143656]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>View</span>
                        </button>
                        <a
                          href={`${coa.fileUrl}?download=1`}
                          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] transition-colors hover:bg-[#edf3f9]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download</span>
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* WHY RUSHMODA */}
      <section id="science" className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:py-16">
        <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-5">
            {content.science_eyebrow && (
              <p className="mb-2 text-xs font-medium text-[#52687c] sm:text-sm">
                {content.science_eyebrow}
              </p>
            )}
            <h2 className="mb-3 text-[clamp(1.6rem,3vw,2.2rem)] leading-[1.15] tracking-[-0.02em] text-[#092035] [text-wrap:balance] sm:mb-4">
              <span className="block font-normal">{content.science_title_line1}</span>
              {content.science_title_line2 && (
                <span className="block font-extrabold">{content.science_title_line2}</span>
              )}
            </h2>
            <p className="max-w-md text-[15px] leading-relaxed text-[#52687c]">
              {content.science_description}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:col-span-7">
            {content.science_stats.map((stat, idx) => (
              <div key={idx} className="rounded-xl border border-[#dce6f0] bg-white p-5 sm:p-6">
                <p className="mb-1.5 font-mono text-2xl font-semibold text-[#092035] tabular-nums sm:mb-2">
                  {stat.value}
                </p>
                <h3 className="mb-1 text-[15px] font-semibold text-[#092035]">
                  {stat.title}
                </h3>
                <p className="text-sm text-[#52687c]">{stat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* DARK LAB BANNER */}
      <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl bg-[#092035] text-white lg:grid-cols-12">
          <div className="relative aspect-[16/10] sm:aspect-[16/9] lg:col-span-6 lg:aspect-auto lg:min-h-[260px]">
            <img
              src={labBannerImage}
              alt="Stainless steel shaker bottle and glass beaker in a sports nutrition testing lab"
              referrerPolicy="no-referrer"
              onError={() => {
                if (labBannerImage !== DEFAULT_LAB_BANNER_IMAGE) {
                  setLabBannerImage(DEFAULT_LAB_BANNER_IMAGE);
                }
              }}
              className="h-full w-full object-cover object-center"
            />
          </div>
          <div className="flex flex-col justify-center p-6 sm:p-8 lg:col-span-6 lg:p-12">
            {content.banner_eyebrow && (
              <p className="mb-2 text-xs font-medium text-[#a7c0d8] sm:text-sm">
                {content.banner_eyebrow}
              </p>
            )}
            <h2 className="mb-3 text-[clamp(1.55rem,3vw,2.25rem)] leading-[1.14] tracking-[-0.015em] [text-wrap:balance] sm:mb-4">
              <span className="block font-normal">{content.banner_title_line1}</span>
              {content.banner_title_line2 && (
                <span className="block font-extrabold">{content.banner_title_line2}</span>
              )}
            </h2>
            <p className="mb-6 max-w-md text-[15px] leading-relaxed text-[#c9daea] sm:mb-7">
              {content.banner_description}
            </p>
            <div>
              <a
                href="#faq"
                className="inline-flex h-11 w-full shrink-0 items-center justify-center rounded-lg bg-white px-6 text-sm font-semibold text-[#092035] whitespace-nowrap transition-colors hover:bg-[#e8f0f7] sm:w-auto"
              >
                {content.banner_cta_label}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ SECTION */}
      {content.faqs.length > 0 && (
        <section id="faq" className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
          <div className="rounded-2xl border border-[#dce6f0] bg-white p-5 sm:p-7 lg:p-10">
            <h2 className="mb-5 text-[clamp(1.5rem,2.8vw,2.1rem)] font-normal tracking-[-0.02em] text-[#092035] sm:mb-7">
              {content.faq_title_prefix}{' '}
              {content.faq_title_accent && (
                <strong className="font-extrabold">{content.faq_title_accent}</strong>
              )}
            </h2>
            <div className="divide-y divide-[#e4ecf4] border-y border-[#e4ecf4]">
              {content.faqs.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={`${item.q}-${idx}`}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 py-4 text-left text-[15px] font-semibold text-[#092035] sm:py-5 sm:text-[15.5px]"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`h-5 w-5 shrink-0 text-[#52687c] transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="max-w-3xl pb-4 text-[14.5px] leading-relaxed text-[#52687c] sm:pb-5 sm:text-[15px]">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* FOOTER */}
      <footer className="bg-[#092035] text-[#b9cbe0]">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
          <div className="mb-8 grid grid-cols-2 gap-x-6 gap-y-8 sm:mb-10 lg:grid-cols-4">
            <div className="col-span-2 lg:col-span-1">
              <p className="mb-2 text-base font-bold text-white">{content.site_name}</p>
              <p className="text-sm leading-relaxed text-[#92aac2]">
                {content.footer_tagline}
              </p>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Shop</h3>
              <ul className="space-y-2 text-sm">
                <li>
                  <a
                    href="#products"
                    onClick={() => setActiveTab('Products')}
                    className="hover:text-white"
                  >
                    Products
                  </a>
                </li>
                <li>
                  <a
                    href="#products"
                    onClick={() => setActiveTab('Certificate of Analysis')}
                    className="hover:text-white"
                  >
                    Certificate of Analysis
                  </a>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Support</h3>
              <ul className="space-y-2 text-sm">
                <li>
                  <a href="#faq" className="hover:text-white">
                    FAQs
                  </a>
                </li>
                {contactTelUrl && (
                  <li>
                    <a
                      href={contactTelUrl}
                      className="inline-flex items-center gap-1.5 font-mono text-xs hover:text-white"
                    >
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span>{content.contact_phone}</span>
                    </a>
                  </li>
                )}
                {contactWhatsAppUrl && (
                  <li>
                    <a
                      href={contactWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 hover:text-white"
                    >
                      <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#4ade80]" />
                      <span>WhatsApp</span>
                    </a>
                  </li>
                )}
                {contactTelegramUrl && (
                  <li>
                    <a
                      href={contactTelegramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 hover:text-white"
                    >
                      <Send className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                      <span>Telegram</span>
                    </a>
                  </li>
                )}
                <li>
                  <button
                    type="button"
                    onClick={onNavigateAdmin}
                    className="cursor-pointer hover:text-white"
                  >
                    Admin Portal
                  </button>
                </li>
              </ul>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Company</h3>
              <ul className="space-y-2 text-sm">
                <li>
                  <a href="#science" className="hover:text-white">
                    Our Science
                  </a>
                </li>
                <li>
                  <a href="#products" className="hover:text-white">
                    Full Catalog
                  </a>
                </li>
              </ul>
            </div>
          </div>
          <div className="flex flex-col justify-between gap-2 border-t border-white/12 pt-6 text-xs text-[#8fa9c4] sm:flex-row">
            <span>{content.copyright_text}</span>
            <span>
              {freeShippingThreshold === 0
                ? 'Free delivery on every order'
                : `Free delivery on orders over $${freeShippingThreshold}`}
            </span>
          </div>
        </div>
      </footer>

      {/* TOAST */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 rounded-lg bg-[#092035] px-4 py-2.5 text-center text-sm font-medium text-white shadow-lg sm:bottom-6 sm:w-auto"
        >
          {toast}
        </div>
      )}

      {/* FLOATING WHATSAPP & TELEGRAM QUICK CONTACT */}
      {!cartOpen && !searchOpen && !mobileMenuOpen && !previewCoa && (contactWhatsAppUrl || contactTelegramUrl) && (
        <div className="fixed right-4 bottom-4 z-30 flex flex-col gap-2.5 sm:right-6 sm:bottom-6">
          {contactTelegramUrl && (
            <a
              href={contactTelegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Message us on Telegram"
              title="Order on Telegram"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0284c7] text-white shadow-[0_8px_20px_rgba(2,132,199,0.35)] transition-transform hover:scale-105 hover:bg-[#0369a1]"
            >
              <Send className="h-5 w-5" />
            </a>
          )}
          {contactWhatsAppUrl && (
            <a
              href={contactWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Message us on WhatsApp"
              title="Order on WhatsApp"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#16a34a] text-white shadow-[0_8px_20px_rgba(22,163,74,0.35)] transition-transform hover:scale-105 hover:bg-[#15803d]"
            >
              <MessageCircle className="h-5 w-5" />
            </a>
          )}
        </div>
      )}

      {/* BACKDROP */}
      {(cartOpen || searchOpen) && (
        <div
          className="fixed inset-0 z-40 bg-[#092035]/45 backdrop-blur-[2px]"
          onClick={() => {
            setCartOpen(false);
            setSearchOpen(false);
          }}
        />
      )}

      {/* SEARCH MODAL */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search products"
          className="fixed inset-x-3 top-5 z-50 flex max-h-[calc(100dvh-2.5rem)] flex-col rounded-2xl border border-[#dce6f0] bg-white p-4 shadow-[0_24px_48px_rgba(9,32,53,0.2)] sm:inset-x-auto sm:top-[12%] sm:left-1/2 sm:w-[min(520px,92vw)] sm:-translate-x-1/2 sm:p-5"
        >
          <div className="mb-3 flex shrink-0 items-center justify-between">
            <h2 className="text-base font-bold text-[#092035]">Search Products</h2>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              aria-label="Close search"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035] sm:h-9 sm:w-9"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="relative mb-3 shrink-0 sm:mb-4">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#52687c]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by flavor, formula, or highlight..."
              className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-4 pl-10 text-base text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none sm:text-sm"
            />
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {searchResults.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#52687c]">
                No products found for &ldquo;{searchQuery}&rdquo;.
              </p>
            ) : (
              searchResults.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#e5edf5] bg-[#f8fbff] p-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-white">
                      <BottleVisual
                        name={p.name}
                        label={p.label}
                        badge={p.badge}
                        capColor={p.cap_color}
                        imageUrl={p.image_url}
                        compact
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#092035]">{p.name}</p>
                      <p className="truncate text-xs text-[#52687c]">
                        {p.sub} · <span className="font-mono tabular-nums">${Number(p.price).toFixed(2)}</span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={p.stock <= 0}
                    onClick={() => {
                      addToCart(p);
                      setSearchOpen(false);
                      setCartOpen(true);
                    }}
                    className="h-9 shrink-0 cursor-pointer rounded-lg bg-[#092035] px-3.5 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#143656] disabled:cursor-not-allowed disabled:bg-[#cbd7e3] disabled:text-[#52687c]"
                  >
                    {p.stock <= 0 ? 'Sold out' : 'Add'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CART & CHECKOUT DRAWER */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Your product cart"
        className={`fixed top-0 right-0 z-50 flex h-[100dvh] w-full flex-col bg-white shadow-[-16px_0_40px_rgba(9,32,53,0.16)] transition-transform duration-200 sm:w-[430px] ${
          cartOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#e4ecf4] px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 className="text-base font-bold text-[#092035]">
            Your Cart{' '}
            <span className="font-mono text-sm font-normal text-[#52687c] tabular-nums">
              ({cartCount})
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Close cart"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035] sm:h-9 sm:w-9"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable combined body so checkout form never crushes items on short mobile viewports */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="flex-1 px-4 py-4 sm:px-6 sm:py-5">
            {receipt ? (
              <div className="rounded-xl border border-[#cde5d6] bg-[#f4fbf6] p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#166534] text-white">
                    <Check className="h-5 w-5" />
                  </div>
                  <span className="rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-[#166534] ring-1 ring-[#cde5d6]">
                    {receipt.status}
                  </span>
                </div>
                <h3 className="mb-0.5 text-lg font-bold text-[#092035]">
                  Order #{receipt.orderNumber} Confirmed
                </h3>
                <p className="mb-3 font-mono text-[11px] text-[#355a44] tabular-nums">
                  {formatOrderTimestamp(receipt.createdAt)}
                </p>

                <div className="mb-3 space-y-1 rounded-lg border border-[#cde5d6] bg-white/80 p-3 text-xs text-[#0c2338]">
                  <p className="font-semibold text-[#092035]">{receipt.customerName}</p>
                  <p className="break-all text-[#3b5268]">{receipt.customerEmail}</p>
                  <p className="font-mono text-[#3b5268]">{receipt.customerPhone}</p>
                  <p className="text-[#52687c]">{receipt.shippingAddress}</p>
                </div>

                <div className="space-y-2 border-y border-[#cde5d6] py-3 text-sm">
                  {receipt.items.map((item, idx) => (
                    <div
                      key={`${item.productName}-${idx}`}
                      className="flex items-baseline justify-between gap-2"
                    >
                      <span className="text-[#092035]">
                        <span className="font-mono font-semibold tabular-nums">
                          {item.quantity}×
                        </span>{' '}
                        {item.productName}{' '}
                        <span className="font-mono text-[11px] text-[#52687c] tabular-nums">
                          (${item.unitPrice.toFixed(2)})
                        </span>
                      </span>
                      <span className="shrink-0 font-mono tabular-nums text-[#092035]">
                        ${(item.quantity * item.unitPrice).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 mb-4 flex justify-between text-sm font-bold text-[#092035]">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">
                    ${receipt.totalAmount.toFixed(2)}
                  </span>
                </div>

                {receipt.assignedRepName && (
                  <p className="mb-3 rounded-lg bg-white/80 px-3 py-1.5 text-xs text-[#355a44] ring-1 ring-[#cde5d6]">
                    Sales Rep: <strong className="text-[#092035]">{receipt.assignedRepName}</strong>
                  </p>
                )}

                {telegramAutoSent && (
                  <p className="mb-3 rounded-lg bg-[#e0f2fe] px-3 py-2 text-[11.5px] font-medium text-[#0c4a6e]">
                    {telegramRecipients.length > 0
                      ? `Order summary sent on Telegram to ${telegramRecipients.join(', ')}.`
                      : 'Your order summary has been sent to our Telegram sales team.'}
                  </p>
                )}

                <div className="space-y-2">
                  {receiptTelegramUrl && (
                    <a
                      href={receiptTelegramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0284c7] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0369a1]"
                    >
                      <Send className="h-4 w-4 shrink-0" />
                      <span>Send Order on Telegram</span>
                    </a>
                  )}
                  <div
                    className={`grid gap-2 ${
                      receiptWhatsAppUrl ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {receiptWhatsAppUrl && (
                      <a
                        href={receiptWhatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#16a34a] px-3 text-xs font-semibold text-white hover:bg-[#15803d]"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(receiptMessage);
                          setCopiedReceipt(true);
                          window.setTimeout(() => setCopiedReceipt(false), 2200);
                        } catch {
                          setToast('Could not copy order details.');
                        }
                      }}
                      className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#cde5d6] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf7f0]"
                    >
                      {copiedReceipt ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#166534]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Details</span>
                        </>
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReceipt(null);
                      setTelegramAutoSent(false);
                      setCopiedReceipt(false);
                      setCartOpen(false);
                    }}
                    className="h-10 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white hover:bg-[#143656]"
                  >
                    Continue Shopping
                  </button>
                </div>
              </div>
            ) : cart.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center py-14 text-center">
                <ShoppingBag className="mb-3 h-10 w-10 text-[#9db0c2]" />
                <p className="mb-1 text-sm font-semibold text-[#092035]">Your cart is empty</p>
                <p className="mb-5 text-sm text-[#52687c]">
                  Add any product to start your order.
                </p>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="h-11 cursor-pointer rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656] sm:h-10"
                >
                  Browse Products
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {remainingForFreeShipping > 0 ? (
                  <p className="text-xs text-[#52687c]">
                    Add{' '}
                    <span className="font-mono font-semibold text-[#092035] tabular-nums">
                      ${remainingForFreeShipping.toFixed(2)}
                    </span>{' '}
                    more for free delivery.
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[#166534]">
                    Your order qualifies for free tracked delivery.
                  </p>
                )}

                {cart.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center gap-3 rounded-xl border border-[#e4ecf4] bg-[#f8fbff] p-3"
                  >
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-white">
                      <BottleVisual
                        name={item.name}
                        label={item.label}
                        badge=""
                        capColor={item.cap_color}
                        imageUrl={item.image_url}
                        compact
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#092035]">{item.name}</p>
                      <p className="font-mono text-xs text-[#52687c] tabular-nums">
                        ${item.price.toFixed(2)} each
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex items-center rounded-md border border-[#d2dfec] bg-white">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${item.name}`}
                            onClick={() => updateCartQty(item.productId, -1)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center text-[#092035] hover:bg-[#edf3f9] sm:h-7 sm:w-7"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${item.name}`}
                            onClick={() => updateCartQty(item.productId, 1)}
                            className="flex h-9 w-9 cursor-pointer items-center justify-center text-[#092035] hover:bg-[#edf3f9] sm:h-7 sm:w-7"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${item.name}`}
                          onClick={() => removeCartItem(item.productId)}
                          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-[#6b8197] hover:bg-[#fee2e2] hover:text-[#991b1b] sm:h-7 sm:w-7"
                        >
                          <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold text-[#092035] tabular-nums">
                      ${(item.qty * item.price).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {!receipt && cart.length > 0 && (
            <form
              onSubmit={handleCheckout}
              className="shrink-0 space-y-2.5 border-t border-[#e4ecf4] bg-[#f8fbff] px-4 py-4 sm:px-6"
            >
              <div className="flex items-baseline justify-between pb-1">
                <span className="text-sm font-semibold text-[#092035]">Subtotal</span>
                <span className="font-mono text-base font-bold text-[#092035] tabular-nums">
                  ${cartSubtotal.toFixed(2)}
                </span>
              </div>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Full Name"
                className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm"
              />
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="Email Address"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm"
                />
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Phone Number"
                  className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm"
                />
              </div>
              <input
                type="text"
                required
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Delivery Address or Gym Location"
                className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm"
              />
              {content.telegram_routing_mode === 'customer_choice' &&
                activeSalesReps.length > 0 && (
                  <div>
                    <label
                      htmlFor="checkout-sales-rep"
                      className="mb-1 block text-[11px] font-semibold text-[#3b5268]"
                    >
                      Sales Representative
                    </label>
                    <select
                      id="checkout-sales-rep"
                      value={effectiveSelectedRep?.id || ''}
                      onChange={(e) => setSelectedSalesRepId(e.target.value)}
                      className="h-10 w-full cursor-pointer rounded-lg border border-[#cbd9e8] bg-white px-3 text-base text-[#092035] focus:border-[#143656] focus:outline-none sm:text-sm"
                    >
                      {activeSalesReps.map((rep) => (
                        <option key={rep.id} value={rep.id}>
                          {rep.name || rep.telegram_contact || 'Sales Rep'}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              {checkoutError && (
                <p className="rounded-lg bg-[#fee2e2] px-3 py-2 text-xs font-medium text-[#991b1b]">
                  {checkoutError}
                </p>
              )}
              <button
                type="submit"
                disabled={submittingOrder}
                className="h-11 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white transition-colors hover:bg-[#143656] disabled:cursor-not-allowed disabled:opacity-65"
              >
                {submittingOrder ? 'Placing order…' : 'Place Order'}
              </button>
              {(cartWhatsAppUrl || cartTelegramUrl) && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-center text-[11px] font-medium text-[#52687c]">
                    Or reach out directly to buy
                  </p>
                  <div
                    className={`grid gap-2 ${
                      cartWhatsAppUrl && cartTelegramUrl ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {cartWhatsAppUrl && (
                      <a
                        href={cartWhatsAppUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#16a34a] px-3 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#15803d]"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    {cartTelegramUrl && (
                      <a
                        href={cartTelegramUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#0284c7] px-3 text-xs font-semibold text-white whitespace-nowrap hover:bg-[#0369a1]"
                      >
                        <Send className="h-4 w-4 shrink-0" />
                        <span>Telegram</span>
                      </a>
                    )}
                  </div>
                </div>
              )}
              <p className="text-center text-[11.5px] text-[#52687c]">
                Place Order first to confirm your order number and match our Telegram &amp; admin records.
              </p>
            </form>
          )}
        </div>
      </aside>

      {/* COA PREVIEW MODAL */}
      {previewCoa && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewCoa.title}
          onClick={() => setPreviewCoa(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#092035]/65 p-3 backdrop-blur-[2px] sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#dce6f0] bg-white shadow-[0_24px_48px_rgba(9,32,53,0.3)]"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e4ecf4] px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-[#092035]">
                  {previewCoa.title}
                </h2>
                <p className="mt-0.5 text-xs text-[#52687c]">
                  {previewCoa.productName}
                  {previewCoa.batchNumber ? ` · Lot ${previewCoa.batchNumber}` : ''}
                  {previewCoa.labName ? ` · ${previewCoa.labName}` : ''}
                  {previewCoa.testDate ? ` · ${previewCoa.testDate}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={previewCoa.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden h-9 items-center gap-1.5 rounded-lg border border-[#d2dfec] bg-white px-3 text-xs font-semibold text-[#092035] hover:bg-[#edf3f9] sm:inline-flex"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open</span>
                </a>
                <a
                  href={`${previewCoa.fileUrl}?download=1`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#092035] px-3 text-xs font-semibold text-white hover:bg-[#143656]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewCoa(null)}
                  aria-label="Close preview"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-auto bg-[#f4f7fb] p-3 sm:p-5">
              {previewCoa.mimeType === 'application/pdf' ? (
                <div className="space-y-3">
                  <iframe
                    src={previewCoa.fileUrl}
                    title={previewCoa.title}
                    className="h-[68dvh] w-full rounded-lg border border-[#dce6f0] bg-white"
                  />
                  <p className="text-center text-xs text-[#52687c]">
                    If the PDF does not display inline on your device,{' '}
                    <a
                      href={previewCoa.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#092035] underline"
                    >
                      open it in a new tab
                    </a>{' '}
                    or download it above.
                  </p>
                </div>
              ) : (
                <img
                  src={previewCoa.fileUrl}
                  alt={previewCoa.title}
                  className="mx-auto max-h-[72dvh] w-auto rounded-lg border border-[#dce6f0] bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
