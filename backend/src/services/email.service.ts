import nodemailer from 'nodemailer';
import { config } from '../config';

interface SendPasswordResetParams {
  to: string;
  name?: string;
  otp: string;
}

export interface SendEmailVerificationParams {
  to: string;
  name?: string;
  verificationUrl: string;
  role?: string;
}

export interface SendAccountActivationParams {
  to: string;
  name?: string;
  activationUrl: string;
}

/**
 * Creates and returns a configured nodemailer transporter
 */
const getTransporter = () => {
  // Safety guard: Never send real emails in test mode or when MOCK_EMAIL is true
  if (process.env.MOCK_EMAIL === 'true' || process.env.NODE_ENV === 'test' || !config.smtp.user || !config.smtp.pass) {
    return null;
  }

  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.pass,
    },
  });
};

export const verifyEmailDeliveryConfiguration = async (): Promise<{
  configured: boolean;
  ready: boolean;
  smtpConnected: boolean;
  deliveryVerified: false;
  note: string;
  error?: string;
}> => {
  const transporter = getTransporter();
  if (!transporter) {
    return {
      configured: false,
      ready: false,
      smtpConnected: false,
      deliveryVerified: false,
      note: 'SMTP credentials are not configured; neither server connectivity nor inbox delivery was verified.',
      error: 'SMTP credentials are not configured.',
    };
  }

  try {
    await transporter.verify();
    return {
      configured: true,
      ready: true,
      smtpConnected: true,
      deliveryVerified: false,
      note: 'SMTP configuration and server connectivity verified. Actual recipient inbox delivery is not tested by transporter.verify().',
    };
  } catch (error: any) {
    return {
      configured: true,
      ready: false,
      smtpConnected: false,
      deliveryVerified: false,
      note: 'SMTP server connectivity/authentication verification failed.',
      error: error?.message || 'SMTP verification failed.',
    };
  }
};

/**
 * Dispatches a password reset email with the 6-digit OTP code
 */
export const sendPasswordResetEmail = async ({
  to,
  name,
  otp,
}: SendPasswordResetParams): Promise<{ success: boolean; simulated?: boolean; error?: string }> => {
  const recipientName = name ? name.trim() : 'Learner';
  const transporter = getTransporter();

  // Never write reset credentials to application logs.
  if (!transporter) {
    return config.nodeEnv === 'production'
      ? { success: false, simulated: true, error: 'Email delivery is not configured.' }
      : { success: true, simulated: true };
  }

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Password Reset Code - Newtoz LMS</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8faf9; margin: 0; padding: 24px; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 540px; margin: 0 auto; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05); border: 1px border #e6ece8;">
    <!-- Top Brand Bar -->
    <tr>
      <td style="height: 6px; background: linear-gradient(90deg, #0d5c4d 0%, #10705e 50%, #f3b738 100%);"></td>
    </tr>

    <!-- Header -->
    <tr>
      <td style="padding: 32px 32px 16px 32px; text-align: center;">
        <h1 style="color: #0d2b26; font-size: 24px; font-weight: 800; margin: 0;">Newtoz Learning Platform</h1>
        <p style="color: #64748b; font-size: 13px; margin-top: 4px;">Next-Gen Cloud Learning & Tuition System</p>
      </td>
    </tr>

    <!-- Body -->
    <tr>
      <td style="padding: 0 32px 24px 32px;">
        <p style="font-size: 15px; line-height: 24px; color: #334155; margin: 0 0 16px 0;">
          Hello <strong>${recipientName}</strong>,
        </p>
        <p style="font-size: 14px; line-height: 22px; color: #475569; margin: 0 0 20px 0;">
          We received a request to reset the password for your Newtoz LMS account. Use the following 6-digit verification code to complete the reset process:
        </p>

        <!-- Big 6-Digit OTP Box -->
        <div style="background-color: #ecf8f5; border: 2px dashed #0d5c4d; border-radius: 16px; padding: 20px; text-align: center; margin: 24px 0;">
          <span style="font-family: 'Courier New', Courier, monospace; font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #0d5c4d; display: inline-block;">
            ${otp}
          </span>
        </div>

        <p style="font-size: 13px; color: #64748b; line-height: 20px; margin: 0 0 12px 0;">
          ⏱️ This verification code is valid for <strong>15 minutes</strong>.
        </p>
        <p style="font-size: 13px; color: #64748b; line-height: 20px; margin: 0;">
          🛡️ If you did not request this password reset, please ignore this email or contact your school administrator. Your account remains secure.
        </p>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="padding: 24px 32px; background-color: #f8faf9; border-top: 1px solid #e6ece8; text-align: center;">
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">
          © ${new Date().getFullYear()} Newtoz LMS. All rights reserved.
        </p>
        <p style="font-size: 11px; color: #94a3b8; margin: 6px 0 0 0;">
          Automated system notification. Please do not reply directly to this email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();

  try {
    const info = await transporter.sendMail({
      from: config.smtp.from,
      to,
      subject: `${otp} is your Newtoz LMS Password Reset Code`,
      text: `Hello ${recipientName},\n\nYour Newtoz LMS password reset verification code is: ${otp}\n\nThis code will expire in 15 minutes.\n\nIf you did not request this, please ignore this email.`,
      html: htmlContent,
    });

    console.log(`✅ [EMAIL DISPATCHED] Password reset code sent to ${to} (MessageId: ${info.messageId})`);
    return { success: true };
  } catch (err: any) {
    console.error(`❌ [EMAIL DISPATCH FAILED] Error sending to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
};

/**
 * Dispatches an account email verification link (15-minute single-use token).
 * Never exposes raw verification tokens in production logs.
 */
export const sendEmailVerificationLink = async ({
  to,
  name,
  verificationUrl,
  role,
}: SendEmailVerificationParams): Promise<{ success: boolean; simulated?: boolean; error?: string }> => {
  const recipientName = name ? name.trim() : 'Learner';
  const roleLabel =
    role === 'TEACHER'
      ? 'Tutor / Educator'
      : role === 'PARENT'
        ? 'Parent / Guardian'
        : 'Student';
  const transporter = getTransporter();

  if (!transporter) {
    if (config.nodeEnv !== 'production') {
      console.log(`\n======================================================`);
      console.log(`📨 [SIMULATED EMAIL DISPATCH - EMAIL VERIFICATION]`);
      console.log(`To: ${to} (${recipientName} • ${roleLabel})`);
      console.log(`Subject: Verify your Newtoz LMS email address`);
      console.log(`⏱️ Expiry: 15 Minutes (Single-Use Link)`);
      console.log(`======================================================\n`);
    } else {
      console.warn(`⚠️ [EMAIL DISPATCH SKIPPED] SMTP transporter not configured for verification email to ${to}`);
    }
    return config.nodeEnv === 'production'
      ? { success: false, simulated: true, error: 'Email delivery is not configured.' }
      : { success: true, simulated: true };
  }

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify Your Email - Newtoz LMS</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8faf9; margin: 0; padding: 24px; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 540px; margin: 0 auto; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05); border: 1px solid #e6ece8;">
    <!-- Top Brand Bar -->
    <tr>
      <td style="height: 6px; background: linear-gradient(90deg, #0d5c4d 0%, #10705e 50%, #f3b738 100%);"></td>
    </tr>

    <!-- Header -->
    <tr>
      <td style="padding: 32px 32px 16px 32px; text-align: center;">
        <h1 style="color: #0d2b26; font-size: 24px; font-weight: 800; margin: 0;">Newtoz Learning Platform</h1>
        <p style="color: #64748b; font-size: 13px; margin-top: 4px;">Next-Gen Cloud Learning &amp; Tuition System</p>
      </td>
    </tr>

    <!-- Body -->
    <tr>
      <td style="padding: 0 32px 24px 32px;">
        <p style="font-size: 15px; line-height: 24px; color: #334155; margin: 0 0 16px 0;">
          Hello <strong>${recipientName}</strong>,
        </p>
        <p style="font-size: 14px; line-height: 22px; color: #475569; margin: 0 0 20px 0;">
          Thank you for registering your <strong>${roleLabel}</strong> account on Newtoz LMS. Please confirm your email address by clicking the button below to activate your account:
        </p>

        <!-- Call to Action Button -->
        <div style="text-align: center; margin: 28px 0;">
          <a href="${verificationUrl}" target="_blank" rel="noopener noreferrer" style="background-color: #0d5c4d; color: #ffffff; font-size: 15px; font-weight: 700; text-decoration: none; padding: 14px 32px; border-radius: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(13, 92, 77, 0.25);">
            Verify Email Address
          </a>
        </div>

        <div style="background-color: #ecf8f5; border: 1px solid #ccebe3; border-radius: 12px; padding: 14px 16px; margin: 20px 0;">
          <p style="font-size: 12px; color: #0d5c4d; line-height: 18px; margin: 0;">
            ⏱️ <strong>Security Notice:</strong> This verification link is valid for <strong>15 minutes</strong> and can only be used <strong>once</strong>.
          </p>
        </div>

        <p style="font-size: 13px; color: #64748b; line-height: 20px; margin: 0;">
          🛡️ If you did not create a Newtoz LMS account, you can safely ignore this email.
        </p>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="padding: 24px 32px; background-color: #f8faf9; border-top: 1px solid #e6ece8; text-align: center;">
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">
          © ${new Date().getFullYear()} Newtoz LMS. All rights reserved.
        </p>
        <p style="font-size: 11px; color: #94a3b8; margin: 6px 0 0 0;">
          Automated security notification. Please do not reply directly to this email.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();

  try {
    const info = await transporter.sendMail({
      from: config.smtp.from,
      to,
      subject: 'Verify your Newtoz LMS email address',
      text: `Hello ${recipientName},\n\nThank you for registering your ${roleLabel} account on Newtoz LMS.\n\nPlease verify your email address by opening the link below (valid for 15 minutes, single-use):\n\n${verificationUrl}\n\nIf you did not create this account, please ignore this email.`,
      html: htmlContent,
    });

    console.log(`✅ [EMAIL DISPATCHED] Verification email sent to ${to} (MessageId: ${info.messageId})`);
    return { success: true };
  } catch (err: any) {
    console.error(`❌ [EMAIL DISPATCH FAILED] Error sending verification email to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
};

/** Sends an account password-establishment link without writing its token to logs. */
export const sendAccountActivationLink = async ({
  to,
  name,
  activationUrl,
}: SendAccountActivationParams): Promise<{ success: boolean; simulated?: boolean; error?: string }> => {
  const recipientName = name?.trim() || 'User';
  const transporter = getTransporter();
  if (!transporter) {
    return config.nodeEnv === 'production'
      ? { success: false, simulated: true, error: 'Email delivery is not configured.' }
      : { success: true, simulated: true };
  }

  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
  try {
    await transporter.sendMail({
      from: config.smtp.from,
      to,
      subject: 'Set up your Newtoz LMS account',
      text: `Hello ${recipientName},\n\nAn account has been created for you. Set your password using this single-use link, valid for 24 hours:\n${activationUrl}\n\nIf you were not expecting this message, contact your organization administrator.`,
      html: `<p>Hello ${escapeHtml(recipientName)},</p><p>An account has been created for you. Use the secure link below to set your password. The link expires in 24 hours and can only be used once.</p><p><a href="${activationUrl}" rel="noreferrer">Set up account</a></p><p>If you were not expecting this message, contact your organization administrator.</p>`,
    });
    return { success: true };
  } catch (error: any) {
    console.error('Account activation email delivery failed:', error?.message || 'Unknown mail error');
    return { success: false, error: 'Email delivery failed.' };
  }
};

export interface SendGuardianLinkRequestParams {
  to: string;
  studentName?: string;
  parentName: string;
  parentEmail: string;
}

export const sendGuardianLinkRequestEmail = async ({
  to,
  studentName,
  parentName,
  parentEmail,
}: SendGuardianLinkRequestParams): Promise<{ success: boolean; simulated?: boolean; error?: string }> => {
  const recipientName = studentName ? studentName.trim() : 'Student';
  const transporter = getTransporter();

  if (!transporter) {
    console.log(`\n======================================================`);
    console.log(`📨 [SIMULATED EMAIL] Guardian Link Request to Student`);
    console.log(`To: ${to}`);
    console.log(`Student: ${recipientName}`);
    console.log(`Parent: ${parentName} (${parentEmail})`);
    console.log(`======================================================\n`);
    return { success: true, simulated: true };
  }

  try {
    const info = await transporter.sendMail({
      from: config.smtp.from,
      to,
      subject: `Guardian Link Request from ${parentName} - LimaT LMS`,
      text: `Hello ${recipientName},\n\n${parentName} (${parentEmail}) has requested to link with your student account as your Parent / Guardian on LimaT LMS.\n\nPlease log in to your student dashboard to review and approve or decline this request.\n\nIf you do not recognize this person, you can safely decline the request in your portal.`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8e4; border-radius: 16px;">
          <h2 style="color: #0d5c4d; margin-top: 0;">Guardian Link Request</h2>
          <p>Hello <strong>${recipientName}</strong>,</p>
          <p><strong>${parentName}</strong> (<a href="mailto:${parentEmail}">${parentEmail}</a>) has requested to link with your LimaT student account as your Parent / Guardian.</p>
          <div style="background-color: #f6f9f7; padding: 16px; border-radius: 12px; margin: 20px 0; border: 1px solid #c4e9e0;">
            <p style="margin: 0; font-weight: bold; color: #082a24;">What can a linked guardian see?</p>
            <p style="margin: 8px 0 0; font-size: 13px; color: #555;">Your enrolled masterclasses, live class schedule, tuition fee invoices, and graded assignment marks.</p>
          </div>
          <p>Please log in to your student portal to <strong>Accept</strong> or <strong>Decline</strong> this connection.</p>
          <p style="font-size: 12px; color: #888; margin-top: 30px;">If you do not know this person, please decline the request in your student portal.</p>
        </div>
      `,
    });

    console.log(`✅ [EMAIL DISPATCHED] Guardian link request sent to ${to} (MessageId: ${info.messageId})`);
    return { success: true };
  } catch (err: any) {
    console.error(`❌ [EMAIL ERROR] Failed to send guardian link request to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
};

