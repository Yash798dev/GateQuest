import Razorpay from 'razorpay';
import config from '../../config/env';

export interface GatewayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string | null;
}

export interface GatewayPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed' | string;
  method?: string | null;
  error_description?: string | null;
}

/** Everything the app needs from Razorpay. Tests inject an in-memory implementation. */
export interface PaymentGateway {
  createOrder(input: { amountPaise: number; currency: string; receipt: string; notes?: Record<string, string> }): Promise<GatewayOrder>;
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
  capturePayment(paymentId: string, amountPaise: number, currency: string): Promise<GatewayPayment>;
}

export class PaymentsNotConfiguredError extends Error {
  constructor() {
    super('Online payments are not configured on this server yet.');
    this.name = 'PaymentsNotConfiguredError';
  }
}

class RazorpayGateway implements PaymentGateway {
  private client: Razorpay;
  constructor(keyId: string, keySecret: string) {
    this.client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  }
  async createOrder(input: { amountPaise: number; currency: string; receipt: string; notes?: Record<string, string> }) {
    const order = await this.client.orders.create({
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      notes: input.notes
    });
    return order as unknown as GatewayOrder;
  }
  async fetchPayment(paymentId: string) {
    return (await this.client.payments.fetch(paymentId)) as unknown as GatewayPayment;
  }
  async fetchOrderPayments(orderId: string) {
    const res: any = await this.client.orders.fetchPayments(orderId);
    return (res?.items ?? []) as GatewayPayment[];
  }
  async capturePayment(paymentId: string, amountPaise: number, currency: string) {
    return (await this.client.payments.capture(paymentId, amountPaise, currency)) as unknown as GatewayPayment;
  }
}

let override: PaymentGateway | null = null;
let real: PaymentGateway | null = null;

export function setGatewayForTests(gateway: PaymentGateway | null): void {
  override = gateway;
}

export function getGateway(): PaymentGateway {
  if (override) return override;
  if (!config.razorpay.configured) throw new PaymentsNotConfiguredError();
  real ??= new RazorpayGateway(config.razorpay.keyId, config.razorpay.keySecret);
  return real;
}

export const paymentsConfigured = (): boolean => Boolean(override) || config.razorpay.configured;
