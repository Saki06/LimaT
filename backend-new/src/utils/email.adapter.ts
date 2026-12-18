/**
 * Provider-independent email delivery abstraction.
 * Never logs raw verification/reset tokens and never claims delivery when unconfigured.
 */
export interface EmailDeliveryResult {
  delivered: boolean;
  provider: string;
  messageId?: string;
  reason?: string;
}

export interface VerificationEmailPayload {
  to: string;
  firstName: string;
  token: string;
  expiresInMinutes: number;
  expiresInSeconds?: number;
}

export interface PasswordResetEmailPayload {
  to: string;
  firstName: string;
  token: string;
  expiresInMinutes: number;
  expiresInSeconds?: number;
}

export interface TransactionalEmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailDeliveryAdapter {
  sendVerificationEmail(payload: VerificationEmailPayload): Promise<EmailDeliveryResult>;
  sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult>;
  sendTransactionalEmail?(payload: TransactionalEmailPayload): Promise<EmailDeliveryResult>;
}

/**
 * Safe default when no SMTP/SES provider is configured.
 * Explicitly reports delivered=false instead of fabricating delivery success.
 */
export class UnconfiguredEmailDeliveryAdapter implements EmailDeliveryAdapter {
  async sendVerificationEmail(_payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
    return {
      delivered: false,
      provider: "unconfigured",
      reason: "No email delivery provider is configured",
    };
  }

  async sendPasswordResetEmail(_payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
    return {
      delivered: false,
      provider: "unconfigured",
      reason: "No email delivery provider is configured",
    };
  }
}

export interface CapturedEmailMessage {
  kind: "EMAIL_VERIFY" | "PASSWORD_RESET";
  to: string;
  firstName: string;
  token: string;
  expiresInMinutes: number;
  expiresInSeconds?: number;
  capturedAt: Date;
}

/**
 * In-memory email adapter strictly for local automated tests.
 */
export class InMemoryEmailDeliveryAdapter implements EmailDeliveryAdapter {
  public readonly sent: CapturedEmailMessage[] = [];

  async sendVerificationEmail(payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
    this.sent.push({
      kind: "EMAIL_VERIFY",
      ...payload,
      capturedAt: new Date(),
    });
    return {
      delivered: true,
      provider: "in-memory-test",
      messageId: `test-verify-${this.sent.length}`,
    };
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
    this.sent.push({
      kind: "PASSWORD_RESET",
      ...payload,
      capturedAt: new Date(),
    });
    return {
      delivered: true,
      provider: "in-memory-test",
      messageId: `test-reset-${this.sent.length}`,
    };
  }

  clear(): void {
    this.sent.length = 0;
  }
}
