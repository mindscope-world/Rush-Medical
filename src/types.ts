import type { SiteContent } from './lib/siteContent.ts';

export type OrderStatus =
  | 'Pending'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export interface Product {
  id: string;
  name: string;
  badge: string;
  sub: string;
  label: string;
  cap_color: string;
  price: number;
  stock: number;
  image_url?: string | null;
  created_at?: string;
}

export interface OrderItem {
  id?: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: string;
  total_amount: number;
  status: OrderStatus;
  created_at: string;
  items: OrderItem[];
}

export interface AdminStats {
  revenue: number;
  totalOrders: number;
  pendingOrders: number;
  totalProducts: number;
  lowStock: number;
}

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  qty: number;
  label: string;
  cap_color: string;
  image_url?: string | null;
}

export interface OrderReceipt {
  orderId: string;
  orderNumber: string;
  totalAmount: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  status: OrderStatus;
  createdAt: string;
  assignedRepId?: string;
  assignedRepName?: string;
  assignedRepTelegram?: string;
  assignedRepWhatsApp?: string;
  items: Array<{
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export interface PdfImageCandidate {
  url: string;
  title?: string;
  sourceUrl?: string;
}

export interface PdfImageSource {
  url: string;
  title?: string;
}

export interface PdfImportedProduct {
  tempId: string;
  selected: boolean;
  name: string;
  badge: string;
  sub: string;
  label: string;
  cap_color: string;
  price: number;
  stock: number;
  image_url: string;
  imageCandidates: PdfImageCandidate[];
  imageCandidateIndex: number;
  imageSources: PdfImageSource[];
  imageStatus: 'idle' | 'loading' | 'found' | 'missing' | 'error';
  imageError?: string;
}

export interface StoreSettings {
  hero_image_url: string;
  lab_banner_image_url: string;
  content: SiteContent;
}

export interface MediaAsset {
  url: string;
  label: string;
  source: 'studio' | 'upload';
  filename?: string;
}

export interface AdminMember {
  email: string;
  displayName: string;
  role: 'owner' | 'admin';
  addedBy: string;
  createdAt: string;
}

export type CoaMimeType = 'application/pdf' | 'image/jpeg' | 'image/png';

export interface CertificateOfAnalysis {
  id: string;
  title: string;
  productId: string | null;
  productName: string;
  batchNumber: string;
  labName: string;
  testDate: string;
  mimeType: CoaMimeType;
  fileName: string;
  fileUrl: string;
  sizeBytes: number;
  chunkCount: number;
  createdAt: string;
  createdBy: string;
}
