// Valeurs alignées sur le contrat OpenAPI (OrderStatus, CancellationReason, ProductType).
export enum OrderStatus {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  PAID = 'PAID',
  PREPARING = 'PREPARING',
  SHIPPED = 'SHIPPED',
  DELIVERED = 'DELIVERED',
  CANCELLED = 'CANCELLED',
}

export enum CancellationReason {
  PAYMENT_EXPIRED = 'PAYMENT_EXPIRED',
  CUSTOMER = 'CUSTOMER',
  ADMIN = 'ADMIN',
}

export enum OrderProductType {
  TEA = 'TEA',
  COFFEE = 'COFFEE',
  CBD = 'CBD',
  BOX = 'BOX',
  ADVENT_CALENDAR = 'ADVENT_CALENDAR',
  ACCESSORY = 'ACCESSORY',
}
