import nodemailer, { Transporter } from "nodemailer";
import { sanitizeDlqErrorReason } from "../infrastructure/queues/queue.manager";
import {
  EmailDeliveryAdapter,
  EmailDeliveryResult,
  PasswordResetEmailPayload,
  TransactionalEmailPayload,
  VerificationEmailPayload,
} from "./email.adapter";
import { logger } from "./logger";

export interface SmtpEmailConfig {
  host: string;
  port: number;
  secure?: boolean;
  requireTls?: boolean;
  user?: string;
  pass?: string;
  from: string;
  appBaseUrl?: string;
}

/**
 * Nodemailer-based SMTP email adapter (Mailpit locally, SES SMTP / production relay in prod).
 * Never logs raw verification/reset tokens or SMTP credentials.
 */
export class SmtpEmailDeliveryAdapter implements EmailDeliveryAdapter {
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly appBaseUrl: string;
  private readonly endpointLabel: string;

  constructor(config: SmtpEmailConfig) {
    if (!config.host || !config.port || !config.from) {
      throw new Error("SmtpEmailDeliveryAdapter requires host, port, and from address");
    }
    this.from = config.from;
    this.appBaseUrl = (config.appBaseUrl ?? "http://localhost:3000").replace(/\/+$/, "");
    this.endpointLabel = `${config.host}:${config.port}`;

    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure ?? false,
      requireTLS: config.requireTls ?? false,
      tls: config.secure || config.requireTls ? { rejectUnauthorized: true, minVersion: "TLSv1.2" } : undefined,
      auth:
        config.user && config.pass
          ? {
              user: config.user,
              pass: config.pass,
            }
          : undefined,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
  }

  async verifyConnection(): Promise<boolean> {
    try {
      await this.transporter.verify();
      return true;
    } catch (err) {
      logger.warn(
        { smtp: this.endpointLabel, errMessage: sanitizeDlqErrorReason(err) },
        "SMTP verification failed"
      );
      return false;
    }
  }

  async sendVerificationEmail(payload: VerificationEmailPayload): Promise<EmailDeliveryResult> {
    const verifyUrl = `${this.appBaseUrl}/verify-email?token=${encodeURIComponent(payload.token)}`;
    const safeName = payload.firstName.trim() || "Student";
    const isNumericOtp = /^\d{6}$/.test(payload.token);
    const isRegistrationChallenge = isNumericOtp || payload.token.startsWith("NTZ-");
    const expiryLabel = payload.expiresInSeconds
      ? `${payload.expiresInSeconds} seconds`
      : `${payload.expiresInMinutes} minutes`;
    const subject = isRegistrationChallenge
      ? "Your Newtoz LMS Verification Code"
      : "Verify your Newtoz LMS email address";

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#f4f7f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f7f6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(13,92,77,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#0d5c4d 0%,#147a67 60%,#b47a16 100%);padding:28px 32px;text-align:center;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,0.16);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;margin-bottom:10px;">
                Newtoz LMS
              </div>
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.3px;">
                ${isRegistrationChallenge ? "Verify Your Email Address" : "Confirm Your Email"}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#0f172a;">
                Hello ${escapeHtml(safeName)},
              </p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.65;color:#475569;">
                ${
                  isRegistrationChallenge
                    ? "Welcome to <strong>Newtoz LMS</strong>! Copy the verification code below and paste it into the registration screen to activate your account."
                    : "Welcome to <strong>Newtoz LMS</strong>! Click the button below to confirm your email address and activate your account."
                }
              </p>
              ${
                isRegistrationChallenge
                  ? `<div style="margin:0 0 22px;padding:18px 20px;background-color:#f0fdf4;border:1.5px dashed #0d5c4d;border-radius:12px;text-align:center;">
                      <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#0d5c4d;margin-bottom:8px;">
                        Verification Code
                      </div>
                      <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:${isNumericOtp ? "28px" : "16px"};font-weight:800;letter-spacing:${isNumericOtp ? "8px" : "1.2px"};color:#0f172a;word-break:break-all;user-select:all;">
                        ${escapeHtml(payload.token)}
                      </div>
                    </div>`
                  : `<div style="margin:0 0 24px;text-align:center;">
                      <a href="${escapeHtml(verifyUrl)}" style="display:inline-block;padding:13px 28px;background-color:#0d5c4d;color:#ffffff;text-decoration:none;border-radius:10px;font-size:14px;font-weight:700;">
                        Verify Email Address
                      </a>
                    </div>`
              }
              <div style="padding:12px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:12px;color:#92400e;margin-bottom:20px;">
                <strong>Security Notice:</strong> This single-use ${isRegistrationChallenge ? "code" : "link"} expires in <strong>${expiryLabel}</strong>. Never share it with anyone.
              </div>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;">
                If you did not request this email, you can safely ignore it. No account will be created without verification.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;font-size:11px;color:#94a3b8;">
              &copy; ${new Date().getFullYear()} Newtoz LMS &bull; Secure Learning Platform
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to: payload.to,
        subject,
        text: [
          `Hello ${safeName},`,
          "",
          isRegistrationChallenge
            ? "Welcome to Newtoz LMS. Copy the verification code below and paste it into the signup form:"
            : "Welcome to Newtoz LMS. Please verify your email address using the link below:",
          verifyUrl,
          "",
          `Verification Code: ${payload.token}`,
          `This verification code expires in ${expiryLabel}.`,
          "",
          "If you did not create this account, you can safely ignore this email.",
        ].join("\n"),
        html,
      });

      logger.info(
        { smtp: this.endpointLabel, messageId: info.messageId, kind: "EMAIL_VERIFY" },
        "Verification email delivered via SMTP"
      );

      return {
        delivered: true,
        provider: "smtp",
        messageId: info.messageId,
      };
    } catch (err) {
      logger.warn(
        { smtp: this.endpointLabel, kind: "EMAIL_VERIFY", errMessage: sanitizeDlqErrorReason(err) },
        "Verification email delivery failed"
      );
      return {
        delivered: false,
        provider: "smtp",
        reason: "SMTP delivery failed",
      };
    }
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailDeliveryResult> {
    const resetUrl = `${this.appBaseUrl}/reset-password?token=${encodeURIComponent(payload.token)}`;
    const safeName = payload.firstName.trim() || "User";
    const expiryText =
      payload.expiresInSeconds && payload.expiresInSeconds > 0
        ? `${payload.expiresInSeconds} seconds`
        : `${payload.expiresInMinutes} minutes`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#f4f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f7fb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(23,55,101,0.08);">
          <tr>
            <td style="background:linear-gradient(135deg,#173765 0%,#1f4d8c 65%,#d9a13b 100%);padding:28px 32px;text-align:center;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,0.16);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;margin-bottom:10px;">
                Newtoz LMS
              </div>
              <h1 style="margin:0;color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.3px;">
                Reset Your Password
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#0f172a;">
                Hello ${escapeHtml(safeName)},
              </p>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#475569;">
                We received a request to reset the password for your <strong>Newtoz LMS</strong> account. Click the button below to choose a new password.
              </p>
              <div style="margin:0 0 24px;text-align:center;">
                <a href="${escapeHtml(resetUrl)}" style="display:inline-block;padding:13px 30px;background-color:#173765;color:#ffffff;text-decoration:none;border-radius:10px;font-size:14px;font-weight:700;letter-spacing:0.2px;">
                  Reset Password
                </a>
              </div>
              <div style="padding:12px 16px;background-color:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:12px;line-height:1.55;color:#92400e;margin-bottom:20px;">
                <strong>Security Notice:</strong> This single-use reset link expires in <strong>${escapeHtml(expiryText)}</strong>. Never share this link with anyone.
              </div>
              <div style="padding:12px 14px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:20px;">
                <div style="font-size:11px;font-weight:700;color:#64748b;margin-bottom:6px;">
                  If the button does not work, copy and paste this link into your browser:
                </div>
                <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:11px;line-height:1.5;color:#173765;word-break:break-all;">
                  ${escapeHtml(resetUrl)}
                </div>
              </div>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#94a3b8;">
                If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;font-size:11px;color:#94a3b8;">
              &copy; ${new Date().getFullYear()} Newtoz LMS &bull; Secure Learning Platform
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to: payload.to,
        subject: "Reset your Newtoz LMS password",
        text: [
          `Hello ${safeName},`,
          "",
          "We received a request to reset your Newtoz LMS password. Use the secure link below to set a new password:",
          resetUrl,
          "",
          `Security Notice: This single-use reset link expires in ${expiryText}.`,
          "",
          "If you did not request a password reset, you can safely ignore this email.",
        ].join("\n"),
        html,
      });

      logger.info(
        { smtp: this.endpointLabel, messageId: info.messageId, kind: "PASSWORD_RESET" },
        "Password reset email delivered via SMTP"
      );

      return {
        delivered: true,
        provider: "smtp",
        messageId: info.messageId,
      };
    } catch (err) {
      logger.warn(
        { smtp: this.endpointLabel, kind: "PASSWORD_RESET", errMessage: sanitizeDlqErrorReason(err) },
        "Password reset email delivery failed"
      );
      return {
        delivered: false,
        provider: "smtp",
        reason: "SMTP delivery failed",
      };
    }
  }

  async sendTransactionalEmail(payload: TransactionalEmailPayload): Promise<EmailDeliveryResult> {
    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to: payload.to,
        subject: payload.subject,
        text: payload.text,
        html: payload.html ?? `<p>${escapeHtml(payload.text)}</p>`,
      });

      logger.info(
        { smtp: this.endpointLabel, messageId: info.messageId, kind: "TRANSACTIONAL" },
        "Transactional email delivered via SMTP"
      );

      return {
        delivered: true,
        provider: "smtp",
        messageId: info.messageId,
      };
    } catch (err) {
      logger.warn(
        { smtp: this.endpointLabel, kind: "TRANSACTIONAL", errMessage: sanitizeDlqErrorReason(err) },
        "Transactional email delivery failed"
      );
      return {
        delivered: false,
        provider: "smtp",
        reason: "SMTP delivery failed",
      };
    }
  }

  close(): void {
    this.transporter.close();
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
