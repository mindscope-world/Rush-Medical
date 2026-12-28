import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  OWNER_ADMIN_EMAIL,
} from './firebase.ts';
import {
  DEFAULT_SITE_CONTENT,
  normalizeSiteContent,
  type SiteContent,
} from './siteContent.ts';
import type {
  AdminMember,
  CertificateOfAnalysis,
  CoaMimeType,
  MediaAsset,
  Order,
  OrderItem,
  OrderReceipt,
  OrderStatus,
  Product,
  StoreSettings,
} from '../types.ts';

export const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_shake_trio_1798022971568.jpg';
export const DEFAULT_LAB_BANNER_IMAGE = '/src/assets/images/banner_lab_quality_1798022973462.jpg';

const STARTER_PRODUCTS: Array<Omit<Product, 'id' | 'created_at'>> = [
  {
    name: 'Double Chocolate',
    badge: '30g Protein',
    sub: 'Whey Isolate Recovery',
    label: 'CHOCO',
    cap_color: '#143d66',
    price: 39,
    stock: 40,
    image_url: '/src/assets/images/shake_double_chocolate_1798022970833.jpg',
  },
  {
    name: 'Vanilla Bean',
    badge: '30g Protein',
    sub: 'Whey Isolate Recovery',
    label: 'VANILLA',
    cap_color: '#143d66',
    price: 39,
    stock: 35,
    image_url: '/src/assets/images/shake_vanilla_bean_1798022971106.jpg',
  },
  {
    name: 'Salted Caramel',
    badge: 'Plant Based',
    sub: 'Organic Pea & Almond',
    label: 'PLANT',
    cap_color: '#2d5a43',
    price: 42,
    stock: 28,
    image_url: '/src/assets/images/shake_salted_caramel_1798022971106.jpg',
  },
  {
    name: 'Iced Mocha',
    badge: 'Zero Sugar',
    sub: 'Whey + 100mg Caffeine',
    label: 'MOCHA',
    cap_color: '#3b2c25',
    price: 44,
    stock: 22,
    image_url: '/src/assets/images/shake_iced_mocha_1798022971279.jpg',
  },
  {
    name: 'Cookies & Cream',
    badge: 'Night Blend',
    sub: 'Slow-Release Casein',
    label: 'CASEIN',
    cap_color: '#143d66',
    price: 41,
    stock: 18,
    image_url: null,
  },
  {
    name: 'Peanut Butter Cup',
    badge: '42g Mass',
    sub: 'High-Calorie Bulking',
    label: 'PRO 42',
    cap_color: '#5e3e1c',
    price: 49,
    stock: 15,
    image_url: null,
  },
];

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function generateSafeId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${Date.now().toString(36)}-${hex}`;
}

function sanitizeImageUrlInput(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 2000);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 2000);
    }
  } catch {
    return null;
  }
  return null;
}

// ==================== PRODUCTS ====================

function mapProductDoc(d: QueryDocumentSnapshot): Product {
  const data = d.data();
  return {
    id: d.id,
    name: String(data.name || ''),
    badge: String(data.badge || ''),
    sub: String(data.sub || ''),
    label: String(data.label || ''),
    cap_color: String(data.cap_color || '#143d66'),
    price: Number(data.price || 0),
    stock: Number(data.stock || 0),
    image_url: typeof data.image_url === 'string' && data.image_url ? data.image_url : null,
    created_at: timestampToIso(data.createdAt),
  };
}

export async function fetchProducts(): Promise<Product[]> {
  const path = 'products';
  try {
    const q = query(collection(db, path), orderBy('name', 'asc'), limit(500));
    const snap = await getDocsFromServer(q);
    return snap.docs.map(mapProductDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeProducts(
  onData: (products: Product[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'products'), orderBy('name', 'asc'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map(mapProductDoc));
    },
    (error) => {
      console.error('Firestore products subscription error:', error);
      onError?.(error);
    },
  );
}

export async function seedStarterProducts(): Promise<void> {
  const path = 'products';
  try {
    const batch = writeBatch(db);
    for (const item of STARTER_PRODUCTS) {
      const id = generateSafeId('prod');
      const ref = doc(db, path, id);
      batch.set(ref, {
        name: item.name,
        badge: item.badge,
        sub: item.sub,
        label: item.label,
        cap_color: item.cap_color,
        price: Number(item.price),
        stock: Math.round(item.stock),
        image_url: item.image_url ?? null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function bulkImportProducts(
  items: Array<{
    name: string;
    badge: string;
    sub: string;
    label: string;
    cap_color: string;
    price: number;
    stock: number;
    image_url: string | null;
  }>,
): Promise<number> {
  if (items.length === 0) return 0;
  const path = 'products';
  const prepared = items.map((payload) => {
    const cleanName = payload.name.trim().slice(0, 80);
    const cleanBadge = (payload.badge.trim() || 'Featured').slice(0, 40);
    const cleanSub = (payload.sub.trim() || 'Catalog Item').slice(0, 80);
    const cleanLabel = (payload.label.trim().toUpperCase() || cleanName.toUpperCase()).slice(
      0,
      12,
    );
    const cleanColor = /^#[0-9a-fA-F]{6}$/.test(payload.cap_color)
      ? payload.cap_color
      : '#143d66';
    const rawPrice = Number(payload.price);
    const cleanPrice = Number.isFinite(rawPrice) && rawPrice > 0 && rawPrice <= 10000
      ? Number(rawPrice.toFixed(2))
      : 0;
    const rawStock = Number(payload.stock);
    const cleanStock = Number.isFinite(rawStock)
      ? Math.max(0, Math.min(100000, Math.round(rawStock)))
      : 25;
    const cleanImage = sanitizeImageUrlInput(payload.image_url);

    if (!cleanName || cleanPrice <= 0) {
      throw new Error(`Invalid product entry "${cleanName || 'Untitled'}": price must be between $0.01 and $10,000.`);
    }

    return {
      name: cleanName,
      badge: cleanBadge,
      sub: cleanSub,
      label: cleanLabel,
      cap_color: cleanColor,
      price: cleanPrice,
      stock: cleanStock,
      image_url: cleanImage,
    };
  });

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < prepared.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = prepared.slice(i, i + CHUNK_SIZE);
      for (const item of slice) {
        const id = generateSafeId('prod');
        const ref = doc(db, path, id);
        batch.set(ref, {
          ...item,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return prepared.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveProduct(
  payload: {
    name: string;
    badge: string;
    sub: string;
    label: string;
    cap_color: string;
    price: number;
    stock: number;
    image_url: string | null;
  },
  existingId?: string | null,
): Promise<string> {
  const cleanName = payload.name.trim().slice(0, 80);
  const cleanBadge = payload.badge.trim().slice(0, 40);
  const cleanSub = payload.sub.trim().slice(0, 80);
  const cleanLabel = payload.label.trim().toUpperCase().slice(0, 12);
  const cleanColor = /^#[0-9a-fA-F]{6}$/.test(payload.cap_color)
    ? payload.cap_color
    : '#143d66';
  const cleanPrice = Number(Number(payload.price).toFixed(2));
  const cleanStock = Math.max(0, Math.min(100000, Math.round(Number(payload.stock))));
  const cleanImage = sanitizeImageUrlInput(payload.image_url);

  if (!cleanName || !cleanBadge || !cleanSub || !cleanLabel) {
    throw new Error('Fill in name, highlight, subtitle, and bottle label.');
  }
  if (!Number.isFinite(cleanPrice) || cleanPrice <= 0 || cleanPrice > 10000) {
    throw new Error('Price must be between $0.01 and $10,000.');
  }

  if (existingId) {
    const path = `products/${existingId}`;
    try {
      await updateDoc(doc(db, 'products', existingId), {
        name: cleanName,
        badge: cleanBadge,
        sub: cleanSub,
        label: cleanLabel,
        cap_color: cleanColor,
        price: cleanPrice,
        stock: cleanStock,
        image_url: cleanImage,
        updatedAt: serverTimestamp(),
      });
      return existingId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const newId = generateSafeId('prod');
  const path = `products/${newId}`;
  try {
    await setDoc(doc(db, 'products', newId), {
      name: cleanName,
      badge: cleanBadge,
      sub: cleanSub,
      label: cleanLabel,
      cap_color: cleanColor,
      price: cleanPrice,
      stock: cleanStock,
      image_url: cleanImage,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeProduct(productId: string): Promise<void> {
  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== SETTINGS ====================

export async function fetchStoreSettings(): Promise<StoreSettings> {
  const path = 'settings/storefront';
  try {
    const snap = await getDoc(doc(db, 'settings', 'storefront'));
    if (!snap.exists()) {
      return {
        hero_image_url: DEFAULT_HERO_IMAGE,
        lab_banner_image_url: DEFAULT_LAB_BANNER_IMAGE,
        content: DEFAULT_SITE_CONTENT,
      };
    }
    const data = snap.data();
    return {
      hero_image_url:
        typeof data.hero_image_url === 'string' && data.hero_image_url.trim()
          ? data.hero_image_url
          : DEFAULT_HERO_IMAGE,
      lab_banner_image_url:
        typeof data.lab_banner_image_url === 'string' && data.lab_banner_image_url.trim()
          ? data.lab_banner_image_url
          : DEFAULT_LAB_BANNER_IMAGE,
      content: normalizeSiteContent(data.content),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveStoreSettings(
  next: {
    hero_image_url?: string;
    lab_banner_image_url?: string;
    content?: SiteContent;
  },
  adminEmail: string,
): Promise<StoreSettings> {
  const path = 'settings/storefront';
  const current = await fetchStoreSettings();
  const updated: StoreSettings = {
    hero_image_url:
      sanitizeImageUrlInput(next.hero_image_url ?? current.hero_image_url) ||
      DEFAULT_HERO_IMAGE,
    lab_banner_image_url:
      sanitizeImageUrlInput(next.lab_banner_image_url ?? current.lab_banner_image_url) ||
      DEFAULT_LAB_BANNER_IMAGE,
    content: normalizeSiteContent(next.content ?? current.content),
  };

  try {
    await setDoc(doc(db, 'settings', 'storefront'), {
      hero_image_url: updated.hero_image_url,
      lab_banner_image_url: updated.lab_banner_image_url,
      content: updated.content,
      updatedBy: adminEmail.trim().toLowerCase(),
      updatedAt: serverTimestamp(),
    });
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ==================== ORDERS ====================

export async function createCustomerOrder(input: {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  items: OrderItem[];
}): Promise<OrderReceipt> {
  const name = input.customerName.trim();
  const email = input.customerEmail.trim();
  const phone = input.customerPhone.trim();
  const address = input.shippingAddress.trim();

  if (name.length < 2 || name.length > 120) {
    throw new Error('Please enter a valid full name.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    throw new Error('Please enter a valid email address.');
  }
  if (phone.length < 6 || phone.length > 40) {
    throw new Error('Please enter a valid phone number.');
  }
  if (address.length < 5 || address.length > 260) {
    throw new Error('Please enter a complete delivery address.');
  }
  if (input.items.length === 0 || input.items.length > 40) {
    throw new Error('Your cart is empty.');
  }

  const cleanItems = input.items.map((item) => ({
    productId: String(item.productId).slice(0, 128),
    productName: String(item.productName).slice(0, 80),
    unitPrice: Number(Number(item.unitPrice).toFixed(2)),
    quantity: Math.max(1, Math.min(500, Math.round(Number(item.quantity)))),
  }));

  const totalAmount = Number(
    cleanItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0).toFixed(2),
  );
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    throw new Error('Order total must be greater than $0.');
  }
  if (totalAmount > 100000) {
    throw new Error('Order total exceeds the $100,000 online checkout limit.');
  }

  const orderId = generateSafeId('ord');
  const orderNumber = `RM-${Math.floor(1000 + Math.random() * 9000)}`;
  const path = `orders/${orderId}`;

  try {
    await setDoc(doc(db, 'orders', orderId), {
      orderNumber,
      customer_name: name,
      customer_email: email,
      customer_phone: phone,
      shipping_address: address,
      total_amount: totalAmount,
      status: 'Pending',
      items: cleanItems,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const createdAtIso = new Date().toISOString();
    return {
      orderId,
      orderNumber,
      totalAmount,
      customerName: name,
      customerEmail: email,
      customerPhone: phone,
      shippingAddress: address,
      status: 'Pending',
      createdAt: createdAtIso,
      items: cleanItems.map(({ productName, quantity, unitPrice }) => ({
        productName,
        quantity,
        unitPrice,
      })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapOrderDoc(d: QueryDocumentSnapshot): Order {
  const data = d.data();
  const rawItems = Array.isArray(data.items) ? data.items : [];
  return {
    id: d.id,
    orderNumber: String(data.orderNumber || d.id.slice(0, 8).toUpperCase()),
    customer_name: String(data.customer_name || ''),
    customer_email: String(data.customer_email || ''),
    customer_phone: String(data.customer_phone || ''),
    shipping_address: String(data.shipping_address || ''),
    total_amount: Number(data.total_amount || 0),
    status: (data.status as OrderStatus) || 'Pending',
    created_at: timestampToIso(data.createdAt),
    items: rawItems.map((it: Record<string, unknown>, idx: number) => ({
      id: `${d.id}-${idx}`,
      productId: String(it.productId || ''),
      productName: String(it.productName || ''),
      unitPrice: Number(it.unitPrice || 0),
      quantity: Number(it.quantity || 1),
    })),
  };
}

export async function listOrders(): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(250));
    const snap = await getDocsFromServer(q);
    return snap.docs.map(mapOrderDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeOrders(
  onData: (orders: Order[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map(mapOrderDoc));
    },
    (error) => {
      console.error('Firestore orders subscription error:', error);
      onError?.(error);
    },
  );
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ==================== MULTI-ADMIN TEAM ====================

export function isOwnerEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase() === OWNER_ADMIN_EMAIL);
}

export async function verifyAdminAccess(user: User): Promise<boolean> {
  if (!user.email || !user.emailVerified) return false;
  const emailLower = user.email.trim().toLowerCase();
  if (emailLower === OWNER_ADMIN_EMAIL) return true;

  const path = `admins/${emailLower}`;
  try {
    const snap = await getDoc(doc(db, 'admins', emailLower));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAdmins(): Promise<AdminMember[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    const items: AdminMember[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        email: String(data.email || d.id),
        displayName: String(data.displayName || d.id),
        role: data.role === 'owner' ? 'owner' : 'admin',
        addedBy: String(data.addedBy || OWNER_ADMIN_EMAIL),
        createdAt: timestampToIso(data.createdAt),
      };
    });

    // Ensure the bootstrapped owner always appears at the top of the team list
    if (!items.some((m) => m.email.toLowerCase() === OWNER_ADMIN_EMAIL)) {
      items.unshift({
        email: OWNER_ADMIN_EMAIL,
        displayName: 'Store Owner',
        role: 'owner',
        addedBy: OWNER_ADMIN_EMAIL,
        createdAt: new Date().toISOString(),
      });
    }

    return items.sort((a, b) => {
      if (a.role === 'owner' && b.role !== 'owner') return -1;
      if (b.role === 'owner' && a.role !== 'owner') return 1;
      return a.email.localeCompare(b.email);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAdminMember(input: {
  email: string;
  displayName: string;
  addedByEmail: string;
}): Promise<void> {
  const emailLower = input.email.trim().toLowerCase();
  const displayName = (input.displayName.trim() || emailLower.split('@')[0]).slice(0, 80);
  const addedBy = input.addedByEmail.trim().toLowerCase();

  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(emailLower) || emailLower.length > 120) {
    throw new Error('Enter a valid email address.');
  }

  const path = `admins/${emailLower}`;
  try {
    await setDoc(doc(db, 'admins', emailLower), {
      email: emailLower,
      displayName,
      role: emailLower === OWNER_ADMIN_EMAIL ? 'owner' : 'admin',
      addedBy,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminMember(email: string): Promise<void> {
  const emailLower = email.trim().toLowerCase();
  if (emailLower === OWNER_ADMIN_EMAIL) {
    throw new Error('The store owner account cannot be removed.');
  }
  const path = `admins/${emailLower}`;
  try {
    await deleteDoc(doc(db, 'admins', emailLower));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== TELEGRAM ONBOARDING INVITES ====================

export interface TelegramInviteRecord {
  tokenHash: string;
  salespersonId: string;
  salespersonName: string;
  expiresAt: string;
  usedAt: string | null;
  claimedChatId: string | null;
  claimedUsername: string | null;
  createdAt: string;
  createdBy: string;
}

export async function createTelegramInviteDoc(input: {
  tokenHash: string;
  salespersonId: string;
  salespersonName: string;
  expiresAtIso: string;
  createdByEmail: string;
}): Promise<void> {
  const path = `telegram_invites/${input.tokenHash}`;
  const expiresDate = new Date(input.expiresAtIso);
  try {
    await setDoc(doc(db, 'telegram_invites', input.tokenHash), {
      tokenHash: input.tokenHash,
      salespersonId: input.salespersonId.slice(0, 48),
      salespersonName: (input.salespersonName.trim() || 'Sales Rep').slice(0, 60),
      expiresAt: Timestamp.fromDate(expiresDate),
      usedAt: null,
      claimedChatId: null,
      claimedUsername: null,
      createdAt: serverTimestamp(),
      createdBy: input.createdByEmail.trim().toLowerCase().slice(0, 120),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listTelegramInvites(): Promise<TelegramInviteRecord[]> {
  const path = 'telegram_invites';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocsFromServer(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        tokenHash: String(data.tokenHash || d.id),
        salespersonId: String(data.salespersonId || ''),
        salespersonName: String(data.salespersonName || ''),
        expiresAt: timestampToIso(data.expiresAt),
        usedAt: data.usedAt ? timestampToIso(data.usedAt) : null,
        claimedChatId:
          typeof data.claimedChatId === 'string' ? data.claimedChatId : null,
        claimedUsername:
          typeof data.claimedUsername === 'string' ? data.claimedUsername : null,
        createdAt: timestampToIso(data.createdAt),
        createdBy: String(data.createdBy || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markTelegramInviteUsed(input: {
  tokenHash: string;
  claimedChatId: string;
  claimedUsername?: string;
}): Promise<void> {
  const path = `telegram_invites/${input.tokenHash}`;
  try {
    await updateDoc(doc(db, 'telegram_invites', input.tokenHash), {
      usedAt: serverTimestamp(),
      claimedChatId: input.claimedChatId.slice(0, 40),
      claimedUsername: input.claimedUsername ? input.claimedUsername.slice(0, 60) : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTelegramInviteDoc(tokenHash: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(tokenHash)) return;
  const path = `telegram_invites/${tokenHash}`;
  try {
    await deleteDoc(doc(db, 'telegram_invites', tokenHash));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== PERSISTENT CLOUD MEDIA ====================

export async function saveCloudMedia(input: {
  dataUrl: string;
  label?: string;
  createdByEmail: string;
}): Promise<{ id: string; url: string; mimeType: string; sizeBytes: number }> {
  const dataUrl = input.dataUrl.trim();
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl,
  );
  if (!match) {
    throw new Error('Upload a valid PNG, JPEG, WebP, or GIF image.');
  }
  const mimeType = match[1];
  const base64Body = match[2];
  const padding = base64Body.endsWith('==') ? 2 : base64Body.endsWith('=') ? 1 : 0;
  const sizeBytes = Math.floor((base64Body.length * 3) / 4) - padding;

  if (dataUrl.length > 750000 || sizeBytes < 12 || sizeBytes > 560000) {
    throw new Error('Compressed image is still too large. Choose a smaller photo.');
  }

  const id = generateSafeId('img');
  const url = `/api/media/${id}`;
  const cleanLabel = (input.label?.trim() || 'Uploaded image').slice(0, 120);
  const createdBy = input.createdByEmail.trim().toLowerCase().slice(0, 120);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'media', id), {
      id,
      mimeType,
      dataUrl,
      sizeBytes,
      createdAt: serverTimestamp(),
      createdBy,
    });
    batch.set(doc(db, 'media_meta', id), {
      id,
      mimeType,
      label: cleanLabel,
      url,
      sizeBytes,
      createdAt: serverTimestamp(),
      createdBy,
    });
    await batch.commit();
    return { id, url, mimeType, sizeBytes };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `media/${id}`);
  }
}

export async function listCloudMediaMeta(): Promise<MediaAsset[]> {
  const path = 'media_meta';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocsFromServer(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        url: String(data.url || `/api/media/${d.id}`),
        label: String(data.label || 'Uploaded image'),
        source: 'upload' as const,
        filename: d.id,
      };
    });
  } catch (error) {
    console.error('Could not load cloud media gallery:', error);
    return [];
  }
}

export async function deleteCloudMedia(mediaId: string): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(mediaId)) return;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'media', mediaId));
    batch.delete(doc(db, 'media_meta', mediaId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `media/${mediaId}`);
  }
}

// ==================== CERTIFICATES OF ANALYSIS (COA) ====================

const COA_CHUNK_CHAR_SIZE = 550000;
const COA_MAX_BYTES = 4 * 1024 * 1024;
const COA_ALLOWED_MIMES: CoaMimeType[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
];

function mapCoaDoc(d: QueryDocumentSnapshot): CertificateOfAnalysis {
  const data = d.data();
  const mime = COA_ALLOWED_MIMES.includes(data.mimeType as CoaMimeType)
    ? (data.mimeType as CoaMimeType)
    : 'application/pdf';
  return {
    id: d.id,
    title: String(data.title || 'Certificate of Analysis'),
    productId: typeof data.productId === 'string' && data.productId ? data.productId : null,
    productName: String(data.productName || ''),
    batchNumber: String(data.batchNumber || ''),
    labName: String(data.labName || ''),
    testDate: String(data.testDate || ''),
    mimeType: mime,
    fileName: String(data.fileName || 'certificate'),
    fileUrl: String(data.fileUrl || `/api/coa/${d.id}`),
    sizeBytes: Number(data.sizeBytes || 0),
    chunkCount: Math.max(1, Number(data.chunkCount || 1)),
    createdAt: timestampToIso(data.createdAt),
    createdBy: String(data.createdBy || ''),
  };
}

export async function listCoas(): Promise<CertificateOfAnalysis[]> {
  const path = 'coas';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(250));
    const snap = await getDocsFromServer(q);
    return snap.docs.map(mapCoaDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeCoas(
  onData: (coas: CertificateOfAnalysis[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'coas'), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map(mapCoaDoc));
    },
    (error) => {
      console.error('Firestore COAs subscription error:', error);
      onError?.(error);
    },
  );
}

export async function createCoa(input: {
  title: string;
  productId: string | null;
  productName: string;
  batchNumber: string;
  labName: string;
  testDate: string;
  fileName: string;
  dataUrl: string;
  createdByEmail: string;
}): Promise<CertificateOfAnalysis> {
  const cleanTitle = input.title.trim().slice(0, 120);
  const cleanProductName = input.productName.trim().slice(0, 80);
  const cleanProductId = input.productId?.trim().slice(0, 128) || null;
  const cleanBatch = input.batchNumber.trim().slice(0, 60);
  const cleanLab = input.labName.trim().slice(0, 80);
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(input.testDate.trim())
    ? input.testDate.trim()
    : '';
  const cleanFileName =
    input.fileName.trim().slice(0, 120) || 'certificate-of-analysis';
  const createdBy = input.createdByEmail.trim().toLowerCase().slice(0, 120);

  if (!cleanTitle || !cleanProductName) {
    throw new Error('Enter a title and product name for this Certificate of Analysis.');
  }

  const match =
    /^data:(application\/pdf|image\/jpeg|image\/png);base64,([A-Za-z0-9+/=]+)$/.exec(
      input.dataUrl.trim(),
    );
  if (!match) {
    throw new Error('Upload a valid PDF, JPEG, or PNG file.');
  }

  const mimeType = match[1] as CoaMimeType;
  const base64Body = match[2];
  const padding = base64Body.endsWith('==') ? 2 : base64Body.endsWith('=') ? 1 : 0;
  const sizeBytes = Math.floor((base64Body.length * 3) / 4) - padding;
  if (sizeBytes < 12 || sizeBytes > COA_MAX_BYTES) {
    throw new Error('COA file must be 4 MB or smaller.');
  }

  const chunks: string[] = [];
  for (let i = 0; i < base64Body.length; i += COA_CHUNK_CHAR_SIZE) {
    chunks.push(base64Body.slice(i, i + COA_CHUNK_CHAR_SIZE));
  }
  if (chunks.length < 1 || chunks.length > 10) {
    throw new Error('COA file is too large for cloud storage (max 4 MB).');
  }

  const id = generateSafeId('coa');
  const fileUrl = `/api/coa/${id}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'coas', id), {
      id,
      title: cleanTitle,
      productId: cleanProductId,
      productName: cleanProductName,
      batchNumber: cleanBatch,
      labName: cleanLab,
      testDate: cleanDate,
      mimeType,
      fileName: cleanFileName,
      fileUrl,
      sizeBytes,
      chunkCount: chunks.length,
      createdAt: serverTimestamp(),
      createdBy,
    });
    for (let i = 0; i < chunks.length; i += 1) {
      batch.set(doc(db, 'coa_chunks', `${id}_${i}`), {
        coaId: id,
        index: i,
        data: chunks[i],
        createdAt: serverTimestamp(),
        createdBy,
      });
    }
    await batch.commit();
    return {
      id,
      title: cleanTitle,
      productId: cleanProductId,
      productName: cleanProductName,
      batchNumber: cleanBatch,
      labName: cleanLab,
      testDate: cleanDate,
      mimeType,
      fileName: cleanFileName,
      fileUrl,
      sizeBytes,
      chunkCount: chunks.length,
      createdAt: new Date().toISOString(),
      createdBy,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `coas/${id}`);
  }
}

export async function updateCoaMeta(
  id: string,
  patch: {
    title: string;
    productId: string | null;
    productName: string;
    batchNumber: string;
    labName: string;
    testDate: string;
  },
): Promise<void> {
  const cleanTitle = patch.title.trim().slice(0, 120);
  const cleanProductName = patch.productName.trim().slice(0, 80);
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(patch.testDate.trim())
    ? patch.testDate.trim()
    : '';
  if (!cleanTitle || !cleanProductName) {
    throw new Error('Title and product name are required.');
  }
  const path = `coas/${id}`;
  try {
    await updateDoc(doc(db, 'coas', id), {
      title: cleanTitle,
      productId: patch.productId?.trim().slice(0, 128) || null,
      productName: cleanProductName,
      batchNumber: patch.batchNumber.trim().slice(0, 60),
      labName: patch.labName.trim().slice(0, 80),
      testDate: cleanDate,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeCoa(coa: CertificateOfAnalysis): Promise<void> {
  const path = `coas/${coa.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'coas', coa.id));
    const totalChunks = Math.max(1, Math.min(10, Math.round(coa.chunkCount || 1)));
    for (let i = 0; i < totalChunks; i += 1) {
      batch.delete(doc(db, 'coa_chunks', `${coa.id}_${i}`));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
