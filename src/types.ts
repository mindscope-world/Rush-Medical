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
  shippingAddress: string;
  items: Array<{
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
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
