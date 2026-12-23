import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { CartItem, OrderReceipt, Product, StoreSettings } from '../types.ts';
import { BottleVisual } from './BottleVisual.tsx';

const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_shake_trio_1798022971568.jpg';
const DEFAULT_LAB_BANNER_IMAGE = '/src/assets/images/banner_lab_quality_1798022973462.jpg';

const CATEGORIES = ['All', 'Whey Isolate', 'Plant Based', 'Casein', 'Mass'] as const;
type CategoryFilter = (typeof CATEGORIES)[number];

const FAQS = [
  {
    q: 'How much protein is in each shake?',
    a: 'Our Whey Isolate line delivers 30g of fast-absorbing protein per bottle with 140 calories and 0g added sugar. Plant Based formulas deliver 24g of organic pea and almond protein.',
  },
  {
    q: 'Are your shakes suitable for lactose sensitivity?',
    a: 'Yes. Cold-filtered Whey Isolate removes 99% of lactose for comfortable digestion, and our Plant Based collection is 100% dairy-free.',
  },
  {
    q: 'How long does delivery take?',
    a: 'Orders are packed the same business day from our cold-storage facility and typically arrive within 1–3 business days. Free shipping applies on orders over $75.',
  },
  {
    q: 'How are stock levels and pricing kept accurate?',
    a: 'Every shake listing and stock count is read live from the store database. Placing an order verifies current availability and reserves your bottles atomically.',
  },
];

interface StorefrontProps {
  onNavigateAdmin: () => void;
}

export function Storefront({ onNavigateAdmin }: StorefrontProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [heroImage, setHeroImage] = useState(DEFAULT_HERO_IMAGE);
  const [labBannerImage, setLabBannerImage] = useState(DEFAULT_LAB_BANNER_IMAGE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('All');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [addedId, setAddedId] = useState<number | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [searching, setSearching] = useState(false);

  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [toast, setToast] = useState<string | null>(null);

  // Checkout state
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);

  async function fetchProducts() {
    try {
      setLoadError(null);
      const res = await fetch('/api/products');
      if (!res.ok) throw new Error('Unable to load shakes right now.');
      const data = (await res.json()) as Product[];
      setProducts(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load catalog.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchProducts();
    fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StoreSettings | null) => {
        if (data?.hero_image_url) setHeroImage(data.hero_image_url);
        if (data?.lab_banner_image_url) setLabBannerImage(data.lab_banner_image_url);
      })
      .catch(() => {
        // Keep default studio images if settings cannot be fetched
      });
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setCartOpen(false);
        setSearchOpen(false);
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

  useEffect(() => {
    if (!searchOpen) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/products?q=${encodeURIComponent(searchQuery)}`);
        if (!res.ok) return;
        const data = (await res.json()) as Product[];
        if (active) setSearchResults(data);
      } finally {
        if (active) setSearching(false);
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery]);

  const filteredProducts = useMemo(() => {
    if (category === 'All') return products;
    return products.filter((p) => {
      const hay = `${p.name} ${p.badge} ${p.sub} ${p.label}`.toLowerCase();
      if (category === 'Whey Isolate') return hay.includes('whey');
      if (category === 'Plant Based') return hay.includes('plant');
      if (category === 'Casein') return hay.includes('casein') || hay.includes('night');
      if (category === 'Mass') return hay.includes('mass') || hay.includes('pro 42');
      return true;
    });
  }, [products, category]);

  const cartCount = useMemo(() => cart.reduce((sum, i) => sum + i.qty, 0), [cart]);
  const cartSubtotal = useMemo(
    () => cart.reduce((sum, i) => sum + i.qty * i.price, 0),
    [cart],
  );
  const freeShippingThreshold = 75;
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - cartSubtotal);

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

  function updateCartQty(productId: number, delta: number) {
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

  function removeCartItem(productId: number) {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }

  async function handleCheckout(e: FormEvent) {
    e.preventDefault();
    setCheckoutError(null);
    if (cart.length === 0) {
      setCheckoutError('Add at least one shake to your cart before checking out.');
      return;
    }

    setSubmittingOrder(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerPhone,
          shippingAddress,
          items: cart.map((i) => ({ productId: i.productId, qty: i.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Order could not be placed.');
      }

      setReceipt(data as OrderReceipt);
      setCart([]);
      setCustomerName('');
      setCustomerEmail('');
      setCustomerPhone('');
      setShippingAddress('');
      await fetchProducts();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmittingOrder(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#edf3f9] text-[#0c2338]">
      {/* TOP BAR CONTRACT: 3 clean zones, single line, zero pills */}
      <header className="sticky top-0 z-30 border-b border-[#092035]/8 bg-[#edf3f9]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            className="flex shrink-0 items-center gap-2.5 text-[17px] font-bold tracking-tight text-[#092035] whitespace-nowrap"
          >
            <svg width="26" height="26" viewBox="0 0 36 36" fill="none" aria-hidden="true">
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
            <span>RushModa</span>
          </a>

          {/* Zone 2: Clean typographic nav links */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-7 text-sm font-medium text-[#3b5268] md:flex"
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

          {/* Zone 3: Search trigger + Primary Cart action */}
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search shakes"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#092035] transition-colors hover:bg-[#092035]/8"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCheckoutError(null);
                setCartOpen(true);
              }}
              className="flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#092035] px-4 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#143656]"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Cart</span>
              <span className="font-mono text-xs tabular-nums text-white/85">
                ({cartCount})
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* HERO SECTION */}
      <section id="top" className="hero-backdrop border-b border-[#dce6f0]">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-stretch gap-10 px-6 py-14 lg:grid-cols-12 lg:py-20">
          <div className="flex flex-col justify-center lg:col-span-5">
            <p className="mb-3 text-sm font-medium text-[#3b5268]">
              Cold-filtered protein nutrition
            </p>
            <h1 className="mb-5 text-[clamp(2.5rem,4.5vw,3.75rem)] leading-[1.04] tracking-[-0.025em] text-[#092035] [text-wrap:balance]">
              <span className="block font-normal">A Stronger</span>
              <span className="block font-extrabold">Tomorrow</span>
            </h1>
            <p className="mb-8 max-w-md text-[15.5px] leading-relaxed text-[#364f66]">
              Ready-to-drink gym protein shakes engineered for faster recovery, clean daily
              macros, and zero added sugar.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href="#products"
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg bg-[#092035] px-6 text-sm font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#143656]"
              >
                Shop the Catalog
              </a>
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#092035]/20 bg-white/75 px-5 text-sm font-semibold text-[#092035] whitespace-nowrap transition-colors hover:bg-white md:hidden"
              >
                Admin Portal
              </button>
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
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-3 px-6 py-4 text-sm font-medium md:grid-cols-4">
          <div className="flex items-center justify-center md:justify-start">
            Third-party verified purity
          </div>
          <div className="flex items-center justify-center md:justify-start">
            30g isolate per bottle
          </div>
          <div className="flex items-center justify-center md:justify-start">
            Zero added sugar
          </div>
          <div className="flex items-center justify-center md:justify-start">
            1–3 day tracked delivery
          </div>
        </div>
      </div>

      {/* FEATURED COLLECTION */}
      <section id="products" className="mx-auto max-w-6xl px-6 py-16 lg:py-20">
        <div className="mb-10 flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="mb-1.5 text-sm font-medium text-[#52687c]">Featured formulas</p>
            <h2 className="text-[clamp(1.65rem,2.8vw,2.25rem)] font-normal tracking-[-0.02em] text-[#092035] [text-wrap:balance]">
              Our Most Popular <strong className="font-extrabold">Shakes</strong>
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Filter shakes by formula"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#e2ebf4] p-1"
          >
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat)}
                  className={`cursor-pointer rounded-md px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-white text-[#092035] shadow-sm'
                      : 'text-[#496075] hover:text-[#092035]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="overflow-hidden rounded-xl border border-[#dce6f0] bg-white p-4"
              >
                <div className="mb-4 aspect-[4/3] w-full animate-pulse rounded-lg bg-[#e9f0f7]" />
                <div className="mb-2 h-3 w-28 animate-pulse rounded bg-[#e9f0f7]" />
                <div className="mb-2 h-5 w-40 animate-pulse rounded bg-[#e9f0f7]" />
                <div className="mb-5 h-4 w-32 animate-pulse rounded bg-[#e9f0f7]" />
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
        ) : filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-[#dce6f0] bg-white p-10 text-center">
            <p className="mb-3 text-sm text-[#52687c]">
              No shakes match the selected formula filter.
            </p>
            <button
              type="button"
              onClick={() => setCategory('All')}
              className="cursor-pointer rounded-lg bg-[#092035] px-5 py-2 text-sm font-semibold text-white hover:bg-[#143656]"
            >
              Show All Shakes
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const inCartQty =
                cart.find((c) => c.productId === product.id)?.qty ?? 0;
              const soldOut = product.stock <= 0;
              const maxReached = !soldOut && inCartQty >= product.stock;
              const justAdded = addedId === product.id;

              return (
                <article
                  key={product.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-[#dce6f0] bg-white p-4 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(9,32,53,0.08)]"
                >
                  <div className="mb-4 aspect-[4/3] w-full overflow-hidden rounded-lg bg-[#f4f7fb]">
                    <BottleVisual
                      name={product.name}
                      label={product.label}
                      badge={product.badge}
                      capColor={product.cap_color}
                      imageUrl={product.image_url}
                      className="transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </div>

                  <div className="mb-1.5 flex items-center gap-2 text-xs text-[#52687c]">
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

                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <h3 className="text-[16px] font-semibold text-[#092035]">
                      {product.name}
                    </h3>
                    <span className="font-mono text-[15px] font-semibold text-[#092035] tabular-nums">
                      ${Number(product.price).toFixed(2)}
                    </span>
                  </div>

                  <p className="mb-5 text-sm text-[#52687c]">{product.sub}</p>

                  <button
                    type="button"
                    disabled={soldOut || maxReached}
                    onClick={() => addToCart(product)}
                    className={`mt-auto flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:bg-[#cbd7e3] disabled:text-[#52687c] ${
                      justAdded
                        ? 'bg-[#14532d] text-white'
                        : 'bg-[#092035] text-white hover:bg-[#143656]'
                    }`}
                  >
                    {soldOut ? (
                      'Out of Stock'
                    ) : maxReached ? (
                      'Max Stock in Cart'
                    ) : justAdded ? (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Added to cart</span>
                      </>
                    ) : (
                      'Add to cart'
                    )}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* WHY RUSHMODA */}
      <section id="science" className="mx-auto max-w-6xl px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="mb-2 text-sm font-medium text-[#52687c]">Why RushModa</p>
            <h2 className="mb-4 text-[clamp(1.7rem,2.8vw,2.2rem)] leading-[1.15] tracking-[-0.02em] text-[#092035] [text-wrap:balance]">
              <span className="block font-normal">Built On Science.</span>
              <span className="block font-extrabold">Backed By Results.</span>
            </h2>
            <p className="max-w-md text-[15px] leading-relaxed text-[#52687c]">
              Every bottle is cold-filtered for smooth texture and clean digestion, with full
              amino acid profiles verified by independent testing laboratories.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            <div className="rounded-xl border border-[#dce6f0] bg-white p-6">
              <p className="mb-2 font-mono text-2xl font-semibold text-[#092035] tabular-nums">
                99%
              </p>
              <h3 className="mb-1 text-[15px] font-semibold text-[#092035]">Pure Isolate</h3>
              <p className="text-sm text-[#52687c]">
                Lactose-reduced filtration with zero amino spiking.
              </p>
            </div>
            <div className="rounded-xl border border-[#dce6f0] bg-white p-6">
              <p className="mb-2 font-mono text-2xl font-semibold text-[#092035] tabular-nums">
                0g
              </p>
              <h3 className="mb-1 text-[15px] font-semibold text-[#092035]">Added Sugar</h3>
              <p className="text-sm text-[#52687c]">
                Clean macronutrients built for lean recovery windows.
              </p>
            </div>
            <div className="rounded-xl border border-[#dce6f0] bg-white p-6">
              <p className="mb-2 font-mono text-2xl font-semibold text-[#092035] tabular-nums">
                6.5g
              </p>
              <h3 className="mb-1 text-[15px] font-semibold text-[#092035]">Natural BCAAs</h3>
              <p className="text-sm text-[#52687c]">
                Full amino acid breakdown printed on every label.
              </p>
            </div>
            <div className="rounded-xl border border-[#dce6f0] bg-white p-6">
              <p className="mb-2 font-mono text-2xl font-semibold text-[#092035] tabular-nums">
                1–3d
              </p>
              <h3 className="mb-1 text-[15px] font-semibold text-[#092035]">Fast Delivery</h3>
              <p className="text-sm text-[#52687c]">
                Shipped cold direct to your home or training gym.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* DARK LAB BANNER */}
      <section className="mx-auto max-w-6xl px-6 py-8">
        <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-2xl bg-[#092035] text-white lg:grid-cols-12">
          <div className="relative min-h-[240px] lg:col-span-6">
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
          <div className="flex flex-col justify-center p-8 lg:col-span-6 lg:p-12">
            <p className="mb-2 text-sm font-medium text-[#a7c0d8]">Train with confidence</p>
            <h2 className="mb-4 text-[clamp(1.7rem,2.8vw,2.25rem)] leading-[1.14] tracking-[-0.015em] [text-wrap:balance]">
              <span className="block font-normal">Real Macros.</span>
              <span className="block font-extrabold">Real Results.</span>
            </h2>
            <p className="mb-7 max-w-md text-[15px] leading-relaxed text-[#c9daea]">
              Each production run is screened for protein purity, heavy metals, and label
              accuracy before it enters live store inventory.
            </p>
            <div>
              <a
                href="#faq"
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg bg-white px-6 text-sm font-semibold text-[#092035] whitespace-nowrap transition-colors hover:bg-[#e8f0f7]"
              >
                Read Our FAQ
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ SECTION */}
      <section id="faq" className="mx-auto max-w-6xl px-6 py-16 lg:py-20">
        <div className="rounded-2xl border border-[#dce6f0] bg-white p-7 lg:p-10">
          <h2 className="mb-7 text-[clamp(1.6rem,2.6vw,2.1rem)] font-normal tracking-[-0.02em] text-[#092035]">
            Frequently <strong className="font-extrabold">Asked Questions</strong>
          </h2>
          <div className="divide-y divide-[#e4ecf4] border-y border-[#e4ecf4]">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left text-[15.5px] font-semibold text-[#092035]"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-5 w-5 shrink-0 text-[#52687c] transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="max-w-3xl pb-5 text-[15px] leading-relaxed text-[#52687c]">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="bg-[#092035] text-[#b9cbe0]">
        <div className="mx-auto max-w-6xl px-6 py-12">
          <div className="mb-10 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="mb-2 text-base font-bold text-white">RushModa</p>
              <p className="text-sm leading-relaxed text-[#92aac2]">
                High-protein gym shakes built for clean recovery and consistent daily training.
              </p>
            </div>
            <div>
              <h3 className="mb-3 text-sm font-semibold text-white">Shop</h3>
              <ul className="space-y-2 text-sm">
                <li>
                  <a href="#products" onClick={() => setCategory('Whey Isolate')} className="hover:text-white">
                    Whey Isolate
                  </a>
                </li>
                <li>
                  <a href="#products" onClick={() => setCategory('Plant Based')} className="hover:text-white">
                    Plant Based
                  </a>
                </li>
                <li>
                  <a href="#products" onClick={() => setCategory('Casein')} className="hover:text-white">
                    Casein Night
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
            <span>© 2026 RushModa. All rights reserved.</span>
            <span>Free delivery on orders over $75</span>
          </div>
        </div>
      </footer>

      {/* TOAST */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-[#092035] px-4 py-2.5 text-sm font-medium text-white shadow-lg"
        >
          {toast}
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
          aria-label="Search shakes"
          className="fixed top-[14%] left-1/2 z-50 w-[min(520px,92vw)] -translate-x-1/2 rounded-2xl border border-[#dce6f0] bg-white p-5 shadow-[0_24px_48px_rgba(9,32,53,0.2)]"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-[#092035]">Search Shakes</h2>
            <button
              type="button"
              onClick={() => setSearchOpen(false)}
              aria-label="Close search"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="relative mb-4">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#52687c]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by flavor, formula, or protein highlight..."
              className="h-11 w-full rounded-lg border border-[#cbd9e8] bg-[#f8fbff] pr-4 pl-10 text-sm text-[#092035] focus:border-[#143656] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {searching ? (
              <p className="py-6 text-center text-sm text-[#52687c]">Searching catalog…</p>
            ) : searchResults.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#52687c]">
                No shakes found for &ldquo;{searchQuery}&rdquo;.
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
        aria-label="Your shake cart"
        className={`fixed top-0 right-0 z-50 flex h-full w-[min(430px,100vw)] flex-col bg-white shadow-[-16px_0_40px_rgba(9,32,53,0.16)] transition-transform duration-200 ${
          cartOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#e4ecf4] px-6 py-4">
          <h2 className="text-base font-bold text-[#092035]">
            Your Shake Cart{' '}
            <span className="font-mono text-sm font-normal text-[#52687c] tabular-nums">
              ({cartCount})
            </span>
          </h2>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            aria-label="Close cart"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-[#52687c] hover:bg-[#edf3f9] hover:text-[#092035]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {receipt ? (
            <div className="rounded-xl border border-[#cde5d6] bg-[#f4fbf6] p-5">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#166534] text-white">
                <Check className="h-5 w-5" />
              </div>
              <h3 className="mb-1 text-lg font-bold text-[#092035]">
                Order #{receipt.orderId} Confirmed
              </h3>
              <p className="mb-4 text-sm text-[#355a44]">
                Thank you, {receipt.customerName}. Your shakes are reserved and preparing for
                dispatch to {receipt.shippingAddress}.
              </p>
              <div className="space-y-2 border-y border-[#cde5d6] py-3 text-sm">
                {receipt.items.map((item) => (
                  <div key={item.productName} className="flex justify-between gap-2">
                    <span className="text-[#092035]">
                      {item.quantity}× {item.productName}
                    </span>
                    <span className="font-mono tabular-nums text-[#092035]">
                      ${(item.quantity * item.unitPrice).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 mb-5 flex justify-between text-sm font-bold text-[#092035]">
                <span>Total Paid</span>
                <span className="font-mono tabular-nums">
                  ${receipt.totalAmount.toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  setCartOpen(false);
                }}
                className="h-10 w-full cursor-pointer rounded-lg bg-[#092035] text-sm font-semibold text-white hover:bg-[#143656]"
              >
                Continue Shopping
              </button>
            </div>
          ) : cart.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-14 text-center">
              <ShoppingBag className="mb-3 h-10 w-10 text-[#9db0c2]" />
              <p className="mb-1 text-sm font-semibold text-[#092035]">Your cart is empty</p>
              <p className="mb-5 text-sm text-[#52687c]">
                Add any protein shake to start your order.
              </p>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="h-10 cursor-pointer rounded-lg bg-[#092035] px-5 text-sm font-semibold text-white hover:bg-[#143656]"
              >
                Browse Shakes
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
                          className="flex h-7 w-7 cursor-pointer items-center justify-center text-[#092035] hover:bg-[#edf3f9]"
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
                          className="flex h-7 w-7 cursor-pointer items-center justify-center text-[#092035] hover:bg-[#edf3f9]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.name}`}
                        onClick={() => removeCartItem(item.productId)}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[#6b8197] hover:bg-[#fee2e2] hover:text-[#991b1b]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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
            className="space-y-2.5 border-t border-[#e4ecf4] bg-[#f8fbff] px-6 py-4"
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
              className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
            />
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                type="email"
                required
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="Email Address"
                className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
              />
              <input
                type="tel"
                required
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Phone Number"
                className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
              />
            </div>
            <input
              type="text"
              required
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              placeholder="Delivery Address or Gym Location"
              className="h-10 w-full rounded-lg border border-[#cbd9e8] bg-white px-3 text-sm text-[#092035] focus:border-[#143656] focus:outline-none"
            />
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
            <p className="text-center text-[11.5px] text-[#52687c]">
              Pay on delivery · Prices and stock verified on the server
            </p>
          </form>
        )}
      </aside>
    </div>
  );
}
