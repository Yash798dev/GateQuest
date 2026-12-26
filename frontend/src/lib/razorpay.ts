/** Loads Razorpay Standard Checkout (official script) on demand. No secret is ever used in the browser. */
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (payload: any) => void) => void;
    };
  }
}

const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<void> | null = null;

export function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('Could not load the payment window. Check your connection and try again.'));
    };
    document.body.appendChild(script);
  });
  return loading;
}

export interface CheckoutOrder {
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId?: string;
  name: string;
  description: string;
  prefill: { name: string; email: string };
}

export interface CheckoutCallbacks {
  onPaid: (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
  onDismiss: () => void;
  onFailed: (reason: string) => void;
}

export async function openCheckout(order: CheckoutOrder, cb: CheckoutCallbacks): Promise<void> {
  await loadRazorpay();
  if (!window.Razorpay || !order.keyId) throw new Error('Payments are not available right now.');
  const rzp = new window.Razorpay({
    key: order.keyId,
    order_id: order.orderId,
    amount: order.amountPaise,
    currency: order.currency,
    name: order.name,
    description: order.description,
    prefill: order.prefill,
    theme: { color: '#7c5cff' },
    // Success here is only a *claim*: the backend verifies the signature and asks Razorpay before unlocking anything.
    handler: cb.onPaid,
    modal: { ondismiss: cb.onDismiss, confirm_close: true }
  });
  rzp.on('payment.failed', (payload: any) => cb.onFailed(payload?.error?.description || 'The payment did not go through.'));
  rzp.open();
}
