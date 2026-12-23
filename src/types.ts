import type { SiteContent } from './lib/siteContent.ts';

export type OrderStatus =
  | 'Pending'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export interface Product {
  id: number;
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
  id: number;
  order_id: number;
  product_id: number | null;
  product_name: string;
  unit_price: number;
  quantity: number;
}

export interface Order {
  id: number;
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
  productId: number;
  name: string;
  price: number;
  qty: number;
  label: string;
  cap_color: string;
  image_url?: string | null;
}

export interface AuthStatus {
  configured: boolean;
  mode: 'env' | 'db' | 'setup';
}

export interface OrderReceipt {
  orderId: number;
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
