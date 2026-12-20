import crypto from 'node:crypto';

export type PaymentProviderName = 'RAZORPAY' | 'CASHFREE' | 'SANDBOX_TEST';

export interface PaymentConfig {
  nodeEnv: string;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
  cashfreeAppId?: string;
  cashfreeSecretKey?: string;
  sandboxWebhookSecret?: string;
}

export interface CreatedPaymentOrder {
  provider: PaymentProviderName;
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
  configured: boolean;
  disabledReason?: string;
  checkoutPayload: Record<string, unknown>;
}

/**
 * Payment Provider Adapter supporting Razorpay, Cashfree, and isolated Test/Sandbox verification.
 * Never confirms payments from unverified client payloads.
 */
export class PaymentGatewayAdapter {
  constructor(private readonly cfg: PaymentConfig) {}

  getAvailableProviders() {
    return {
      razorpay: Boolean(this.cfg.razorpayKeyId && this.cfg.razorpayKeySecret),
      cashfree: Boolean(this.cfg.cashfreeAppId && this.cfg.cashfreeSecretKey),
      sandboxTestAllowed: this.cfg.nodeEnv !== 'production',
    };
  }

  async createServerOrder(params: {
    preferredProvider?: PaymentProviderName;
    orderId: string;
    orderRef: string;
    amountPaise: number;
  }): Promise<CreatedPaymentOrder> {
    const provider = params.preferredProvider || (this.cfg.razorpayKeyId ? 'RAZORPAY' : this.cfg.cashfreeAppId ? 'CASHFREE' : 'SANDBOX_TEST');

    if (provider === 'RAZORPAY') {
      if (!this.cfg.razorpayKeyId || !this.cfg.razorpayKeySecret) {
        return {
          provider: 'RAZORPAY',
          providerOrderId: '',
          amountPaise: params.amountPaise,
          currency: 'INR',
          configured: false,
          disabledReason: 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET not configured.',
          checkoutPayload: {},
        };
      }

      const authHeader = Buffer.from(`${this.cfg.razorpayKeyId}:${this.cfg.razorpayKeySecret}`).toString('base64');
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          currency: 'INR',
          receipt: params.orderRef,
          notes: { orderId: params.orderId },
        }),
      });
      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Razorpay order creation failed: ${errBody}`);
      }
      const data = (await res.json()) as { id: string };
      return {
        provider: 'RAZORPAY',
        providerOrderId: data.id,
        amountPaise: params.amountPaise,
        currency: 'INR',
        configured: true,
        checkoutPayload: {
          keyId: this.cfg.razorpayKeyId,
          orderId: data.id,
          amountPaise: params.amountPaise,
          currency: 'INR',
        },
      };
    }

    if (provider === 'CASHFREE') {
      if (!this.cfg.cashfreeAppId || !this.cfg.cashfreeSecretKey) {
        return {
          provider: 'CASHFREE',
          providerOrderId: '',
          amountPaise: params.amountPaise,
          currency: 'INR',
          configured: false,
          disabledReason: 'CASHFREE_APP_ID and CASHFREE_SECRET_KEY not configured.',
          checkoutPayload: {},
        };
      }
      const cfOrderId = `cf_${params.orderRef}_${Date.now()}`;
      return {
        provider: 'CASHFREE',
        providerOrderId: cfOrderId,
        amountPaise: params.amountPaise,
        currency: 'INR',
        configured: true,
        checkoutPayload: {
          appId: this.cfg.cashfreeAppId,
          orderId: cfOrderId,
          orderAmountRupees: Number((params.amountPaise / 100).toFixed(2)),
          orderCurrency: 'INR',
        },
      };
    }

    if (this.cfg.nodeEnv === 'production') {
      return {
        provider: 'SANDBOX_TEST',
        providerOrderId: '',
        amountPaise: params.amountPaise,
        currency: 'INR',
        configured: false,
        disabledReason: 'Sandbox test payment adapter is disabled in production. Configure Razorpay or Cashfree credentials.',
        checkoutPayload: {},
      };
    }

    return {
      provider: 'SANDBOX_TEST',
      providerOrderId: `sbx_ord_${crypto.randomBytes(6).toString('hex')}`,
      amountPaise: params.amountPaise,
      currency: 'INR',
      configured: true,
      checkoutPayload: {
        mode: 'ISOLATED_TEST_ADAPTER',
        note: 'Requires server-signed webhook delivery — never auto-confirmed by browser.',
      },
    };
  }

  verifyWebhookSignature(params: {
    provider: PaymentProviderName;
    rawPayload: string;
    signatureHeader: string;
  }): boolean {
    if (!params.signatureHeader) return false;

    const secret =
      params.provider === 'RAZORPAY'
        ? this.cfg.razorpayWebhookSecret
        : params.provider === 'CASHFREE'
          ? this.cfg.cashfreeSecretKey
          : this.cfg.sandboxWebhookSecret;

    if (!secret) return false;
    if (params.provider === 'SANDBOX_TEST' && this.cfg.nodeEnv === 'production') {
      return false;
    }

    const expected = crypto.createHmac('sha256', secret).update(params.rawPayload).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(params.signatureHeader.trim(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  signSandboxWebhook(payloadObj: unknown): string {
    if (this.cfg.nodeEnv === 'production' || !this.cfg.sandboxWebhookSecret) {
      throw new Error('Sandbox signing unavailable in production');
    }
    return crypto
      .createHmac('sha256', this.cfg.sandboxWebhookSecret)
      .update(JSON.stringify(payloadObj))
      .digest('hex');
  }
}
