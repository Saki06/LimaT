import { verifyEmailDeliveryConfiguration } from '../src/services/email.service';

async function main() {
  const result = await verifyEmailDeliveryConfiguration();
  if (!result.configured) {
    console.error('SMTP_NOT_CONFIGURED');
    process.exitCode = 1;
    return;
  }
  if (!result.ready) {
    console.error(`SMTP_NOT_READY${result.error ? `: ${result.error}` : ''}`);
    process.exitCode = 1;
    return;
  }
  console.log('SMTP_READY');
}

void main();
