export interface ScienceStat {
  value: string;
  title: string;
  desc: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface SiteContent {
  site_name: string;
  free_shipping_threshold: number;
  hero_kicker: string;
  hero_title_line1: string;
  hero_title_line2: string;
  hero_description: string;
  hero_cta_label: string;
  trust_items: string[];
  products_eyebrow: string;
  products_title_prefix: string;
  products_title_accent: string;
  science_eyebrow: string;
  science_title_line1: string;
  science_title_line2: string;
  science_description: string;
  science_stats: ScienceStat[];
  banner_eyebrow: string;
  banner_title_line1: string;
  banner_title_line2: string;
  banner_description: string;
  banner_cta_label: string;
  faq_title_prefix: string;
  faq_title_accent: string;
  faqs: FaqItem[];
  footer_tagline: string;
  copyright_text: string;
  contact_phone: string;
  whatsapp_number: string;
  telegram_contact: string;
}

export const DEFAULT_SITE_CONTENT: SiteContent = {
  site_name: 'RushModa',
  free_shipping_threshold: 75,
  hero_kicker: 'Cold-filtered protein nutrition',
  hero_title_line1: 'A Stronger',
  hero_title_line2: 'Tomorrow',
  hero_description:
    'Ready-to-drink gym protein shakes engineered for faster recovery, clean daily macros, and zero added sugar.',
  hero_cta_label: 'Shop the Catalog',
  trust_items: [
    'Third-party verified purity',
    '30g isolate per bottle',
    'Zero added sugar',
    '1–3 day tracked delivery',
  ],
  products_eyebrow: 'Featured formulas',
  products_title_prefix: 'Our Most Popular',
  products_title_accent: 'Shakes',
  science_eyebrow: 'Why RushModa',
  science_title_line1: 'Built On Science.',
  science_title_line2: 'Backed By Results.',
  science_description:
    'Every bottle is cold-filtered for smooth texture and clean digestion, with full amino acid profiles verified by independent testing laboratories.',
  science_stats: [
    {
      value: '99%',
      title: 'Pure Isolate',
      desc: 'Lactose-reduced filtration with zero amino spiking.',
    },
    {
      value: '0g',
      title: 'Added Sugar',
      desc: 'Clean macronutrients built for lean recovery windows.',
    },
    {
      value: '6.5g',
      title: 'Natural BCAAs',
      desc: 'Full amino acid breakdown printed on every label.',
    },
    {
      value: '1–3d',
      title: 'Fast Delivery',
      desc: 'Shipped cold direct to your home or training gym.',
    },
  ],
  banner_eyebrow: 'Train with confidence',
  banner_title_line1: 'Real Macros.',
  banner_title_line2: 'Real Results.',
  banner_description:
    'Each production run is screened for protein purity, heavy metals, and label accuracy before it enters live store inventory.',
  banner_cta_label: 'Read Our FAQ',
  faq_title_prefix: 'Frequently',
  faq_title_accent: 'Asked Questions',
  faqs: [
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
  ],
  footer_tagline:
    'High-protein gym shakes built for clean recovery and consistent daily training.',
  copyright_text: '© 2026 RushModa. All rights reserved.',
  contact_phone: '',
  whatsapp_number: '',
  telegram_contact: '',
};

function cleanString(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function cleanAllowEmpty(raw: unknown, fallback: string, maxLen: number): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, maxLen);
}

function cleanPhoneField(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^\d+\s()-]/g, '').trim().slice(0, 24);
}

function cleanTelegramField(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Allow full t.me URLs, @usernames, bare usernames, or phone numbers
  const urlMatch = /^https?:\/\/(?:www\.)?t\.me\/([a-zA-Z0-9_+]+)\/?$/i.exec(trimmed);
  if (urlMatch) {
    const handle = urlMatch[1];
    return handle.startsWith('+') ? handle : `@${handle}`;
  }
  return trimmed.replace(/[^\w+\s@()-]/g, '').trim().slice(0, 40);
}

export function extractPhoneDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function buildTelUrl(raw: string): string | null {
  const digits = extractPhoneDigits(raw);
  if (digits.length < 7 || digits.length > 15) return null;
  const hasPlus = raw.trim().startsWith('+');
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

export function buildWhatsAppUrl(raw: string, message?: string): string | null {
  const digits = extractPhoneDigits(raw);
  if (digits.length < 7 || digits.length > 15) return null;
  const base = `https://wa.me/${digits}`;
  if (message && message.trim()) {
    return `${base}?text=${encodeURIComponent(message.trim())}`;
  }
  return base;
}

export function buildTelegramUrl(raw: string, message?: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const usernameMatch = /^@?([a-zA-Z][a-zA-Z0-9_]{3,31})$/.exec(trimmed);
  if (usernameMatch) {
    const base = `https://t.me/${usernameMatch[1]}`;
    if (message && message.trim()) {
      return `${base}?text=${encodeURIComponent(message.trim())}`;
    }
    return base;
  }

  const digits = extractPhoneDigits(trimmed);
  if (digits.length >= 7 && digits.length <= 15) {
    const base = `https://t.me/+${digits}`;
    if (message && message.trim()) {
      return `${base}?text=${encodeURIComponent(message.trim())}`;
    }
    return base;
  }

  return null;
}

export function normalizeSiteContent(raw: unknown): SiteContent {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SITE_CONTENT;

  const rawThreshold = Number(input.free_shipping_threshold);
  const freeShippingThreshold =
    Number.isFinite(rawThreshold) && rawThreshold >= 0 && rawThreshold <= 10000
      ? Number(rawThreshold.toFixed(2))
      : d.free_shipping_threshold;

  const trustItems =
    Array.isArray(input.trust_items) && input.trust_items.length > 0
      ? input.trust_items
          .slice(0, 6)
          .map((item, idx) =>
            cleanString(item, d.trust_items[idx] || 'Quality guaranteed', 80),
          )
      : [...d.trust_items];

  const scienceStats =
    Array.isArray(input.science_stats) && input.science_stats.length > 0
      ? input.science_stats.slice(0, 6).map((item, idx) => {
          const obj =
            item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
          const fallbackStat = d.science_stats[idx] || {
            value: '100%',
            title: 'Quality',
            desc: 'Verified standard.',
          };
          return {
            value: cleanString(obj.value, fallbackStat.value, 24),
            title: cleanString(obj.title, fallbackStat.title, 60),
            desc: cleanString(obj.desc, fallbackStat.desc, 180),
          };
        })
      : d.science_stats.map((s) => ({ ...s }));

  let faqs: FaqItem[];
  if (Array.isArray(input.faqs)) {
    faqs = input.faqs
      .slice(0, 20)
      .map((item) => {
        const obj =
          item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        return {
          q: typeof obj.q === 'string' ? obj.q.trim().slice(0, 200) : '',
          a: typeof obj.a === 'string' ? obj.a.trim().slice(0, 800) : '',
        };
      })
      .filter((item) => item.q.length > 0 && item.a.length > 0);
  } else {
    faqs = d.faqs.map((f) => ({ ...f }));
  }

  return {
    site_name: cleanString(input.site_name, d.site_name, 48),
    free_shipping_threshold: freeShippingThreshold,
    hero_kicker: cleanAllowEmpty(input.hero_kicker, d.hero_kicker, 80),
    hero_title_line1: cleanString(input.hero_title_line1, d.hero_title_line1, 60),
    hero_title_line2: cleanAllowEmpty(input.hero_title_line2, d.hero_title_line2, 60),
    hero_description: cleanString(input.hero_description, d.hero_description, 320),
    hero_cta_label: cleanString(input.hero_cta_label, d.hero_cta_label, 40),
    trust_items: trustItems,
    products_eyebrow: cleanAllowEmpty(input.products_eyebrow, d.products_eyebrow, 80),
    products_title_prefix: cleanString(
      input.products_title_prefix,
      d.products_title_prefix,
      60,
    ),
    products_title_accent: cleanAllowEmpty(
      input.products_title_accent,
      d.products_title_accent,
      60,
    ),
    science_eyebrow: cleanAllowEmpty(input.science_eyebrow, d.science_eyebrow, 80),
    science_title_line1: cleanString(
      input.science_title_line1,
      d.science_title_line1,
      60,
    ),
    science_title_line2: cleanAllowEmpty(
      input.science_title_line2,
      d.science_title_line2,
      60,
    ),
    science_description: cleanString(
      input.science_description,
      d.science_description,
      360,
    ),
    science_stats: scienceStats,
    banner_eyebrow: cleanAllowEmpty(input.banner_eyebrow, d.banner_eyebrow, 80),
    banner_title_line1: cleanString(
      input.banner_title_line1,
      d.banner_title_line1,
      60,
    ),
    banner_title_line2: cleanAllowEmpty(
      input.banner_title_line2,
      d.banner_title_line2,
      60,
    ),
    banner_description: cleanString(
      input.banner_description,
      d.banner_description,
      360,
    ),
    banner_cta_label: cleanString(input.banner_cta_label, d.banner_cta_label, 40),
    faq_title_prefix: cleanString(input.faq_title_prefix, d.faq_title_prefix, 60),
    faq_title_accent: cleanAllowEmpty(input.faq_title_accent, d.faq_title_accent, 60),
    faqs,
    footer_tagline: cleanString(input.footer_tagline, d.footer_tagline, 240),
    copyright_text: cleanString(input.copyright_text, d.copyright_text, 120),
    contact_phone: cleanPhoneField(input.contact_phone),
    whatsapp_number: cleanPhoneField(input.whatsapp_number),
    telegram_contact: cleanTelegramField(input.telegram_contact),
  };
}
