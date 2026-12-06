import { verifyEmailDeliveryConfiguration } from '../src/services/email.service';

async function main() {
  const result = await verifyEmailDeliveryConfiguration();
  if (!result.configured) {
    console.error('SMTP_NOT_CONFIGURED: SMTP credentials are not configured.');
    process.exitCode = 1;
    return;
  }
  if (!result.smtpConnected) {
    console.error(`SMTP_CONNECTION_FAILED${result.error ? `: ${result.error}` : ''}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMTP_CONNECTION_VERIFIED: SMTP configuration and server authentication succeeded (recipient inbox delivery was not tested).');
}

void main();
