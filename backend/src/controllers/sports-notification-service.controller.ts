import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import {
  decryptProviderConfig,
  encryptProviderConfig,
  isEncryptedProviderConfig,
  mergeProviderConfig,
  removeProviderSecretField,
  type JsonRecord,
  type ProviderChannel,
} from '../services/sportsProviderSecret.service';

type ServiceKind = 'EMAIL' | 'SMS';
type ConfiguredService = {
  id: string;
  tenantId: string;
  provider: string;
  providerConfig: unknown;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  [key: string]: unknown;
};

class ApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

const emailProviders = new Set(['SMTP', 'SENDGRID', 'AWS_SES', 'MAILGUN']);
const smsProviders = new Set(['TWILIO', 'AWS_SNS', 'NEXMO', 'FIREBASE']);

const currentUserId = (req: Request): string | null => {
  const userId = (req as AuthenticatedRequest).user?.userId;
  return typeof userId === 'string' && userId.length > 0 ? userId : null;
};

const requestedTenantId = (req: Request): string | undefined => {
  const values = [req.params.tenantId, req.query.tenantId, (req.body as any)?.tenantId]
    .filter((value) => value !== undefined && value !== null && value !== '');
  if (values.some((value) => typeof value !== 'string' || value.length > 128)) {
    throw new ApiError(400, 'Invalid organization identifier.');
  }
  if (new Set(values).size > 1) throw new ApiError(400, 'Conflicting organization identifiers.');
  return values[0] as string | undefined;
};

const resolveAuthorizedTenant = async (req: Request): Promise<{ tenantId: string; userId: string; role: string }> => {
  const userId = currentUserId(req);
  if (!userId) throw new ApiError(401, 'Authentication required.');
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, tenantId: true, role: true, isActive: true },
  });
  if (!actor || !actor.isActive) throw new ApiError(401, 'Authentication required.');

  const requested = requestedTenantId(req);
  if (actor.role === 'ADMIN') {
    if (!actor.tenantId || (requested && requested !== actor.tenantId)) {
      throw new ApiError(403, 'Not authorized for this organization.');
    }
    return { tenantId: actor.tenantId, userId, role: actor.role };
  }
  if (actor.role === 'SUPER_ADMIN') {
    if (!requested) throw new ApiError(400, 'An organization must be selected.');
    const tenant = await prisma.tenant.findFirst({
      where: { id: requested, deletedAt: null },
      select: { id: true },
    });
    if (!tenant) throw new ApiError(404, 'Organization not found.');
    return { tenantId: tenant.id, userId, role: actor.role };
  }
  throw new ApiError(403, 'Not authorized to manage provider settings.');
};

const providerDelegate = (kind: ServiceKind): any =>
  (kind === 'EMAIL' ? prisma.emailNotificationService : prisma.sMSNotificationService) as any;

const routeParam = (req: Request, name: string): string => {
  const value = req.params[name];
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    throw new ApiError(400, 'Invalid request identifier.');
  }
  return value;
};

const safeServiceProjection = (row: ConfiguredService, kind: ServiceKind) => {
  const configured = Boolean(row.providerConfig);
  const encrypted = isEncryptedProviderConfig(row.providerConfig);
  const common = {
    id: row.id,
    provider: row.provider,
    isActive: row.isActive,
    credentialsConfigured: configured,
    credentialStatus: encrypted ? 'encrypted' : configured ? 'migration_required' : 'not_configured',
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
  return kind === 'EMAIL'
    ? { ...common, senderEmail: row.senderEmail, senderName: row.senderName }
    : { ...common, senderPhoneOrId: row.senderPhoneOrId };
};

const catchSafe = (res: Response, error: unknown): void => {
  if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, message: error.message });
    return;
  }
  // Never forward provider/Prisma errors: they can contain credential values.
  const message = error instanceof Error ? error.message : '';
  const unavailable = /encryption|decrypt/i.test(message);
  res.status(unavailable ? 503 : 500).json({
    success: false,
    message: unavailable
      ? 'Provider credentials are unavailable. Check encryption configuration or migrate legacy settings.'
      : 'Provider settings could not be processed.',
  });
};

const parseIncomingConfig = (value: unknown): JsonRecord | undefined => {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) || isEncryptedProviderConfig(value)) {
    throw new ApiError(400, 'Provider settings must be a plain JSON object.');
  }
  try {
    return mergeProviderConfig({}, value as JsonRecord);
  } catch {
    throw new ApiError(400, 'Provider settings are invalid.');
  }
};

const loadExistingConfig = (row: ConfiguredService, kind: ServiceKind): JsonRecord => {
  if (isEncryptedProviderConfig(row.providerConfig)) {
    return decryptProviderConfig(row.tenantId, kind, row.provider, row.providerConfig);
  }
  if (row.providerConfig && typeof row.providerConfig === 'object' && !Array.isArray(row.providerConfig)) {
    // Legacy plaintext is only read to re-encrypt during an authorized write;
    // runtime notification preparation never treats it as usable credentials.
    return row.providerConfig as JsonRecord;
  }
  return {};
};

const validateProvider = (kind: ServiceKind, provider: unknown): string => {
  if (typeof provider !== 'string' || !(kind === 'EMAIL' ? emailProviders : smsProviders).has(provider)) {
    throw new ApiError(400, 'Unsupported notification provider.');
  }
  return provider;
};

const nonEmptyConfig = (config: JsonRecord): boolean => Object.values(config).some((value) => {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number' || typeof value === 'boolean') return true;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object') return nonEmptyConfig(value as JsonRecord);
  return false;
});

const findScopedService = async (kind: ServiceKind, tenantId: string, serviceId: string) => {
  if (!serviceId || serviceId.length > 128) throw new ApiError(400, 'Invalid service identifier.');
  const row = await providerDelegate(kind).findFirst({ where: { id: serviceId, tenantId } });
  if (!row) throw new ApiError(404, 'Notification service not found.');
  return row as ConfiguredService;
};

const listServices = async (kind: ServiceKind, req: Request, res: Response): Promise<void> => {
  const { tenantId } = await resolveAuthorizedTenant(req);
  const rows = await providerDelegate(kind).findMany({
    where: { tenantId },
    select: kind === 'EMAIL'
      ? { id: true, tenantId: true, provider: true, isActive: true, senderEmail: true, senderName: true, providerConfig: true, createdAt: true, updatedAt: true }
      : { id: true, tenantId: true, provider: true, isActive: true, senderPhoneOrId: true, providerConfig: true, createdAt: true, updatedAt: true },
    orderBy: { updatedAt: 'desc' },
  });
  res.status(200).json({ success: true, data: rows.map((row: ConfiguredService) => safeServiceProjection(row, kind)) });
};

const configureService = async (kind: ServiceKind, req: Request, res: Response): Promise<void> => {
  const scope = await resolveAuthorizedTenant(req);
  const provider = validateProvider(kind, req.body?.provider);
  const sender = kind === 'EMAIL' ? req.body?.senderEmail : req.body?.senderPhoneOrId;
  const senderName = kind === 'EMAIL' ? req.body?.senderName : undefined;
  if (typeof sender !== 'string' || sender.trim().length === 0 || sender.length > 255 ||
      (kind === 'EMAIL' && senderName !== undefined && senderName !== null &&
        (typeof senderName !== 'string' || senderName.length > 120))) {
    throw new ApiError(400, 'A valid sender address or identifier is required.');
  }
  const incomingConfig = parseIncomingConfig(req.body?.providerConfig);
  const delegate = providerDelegate(kind);
  const existing = await delegate.findFirst({ where: { tenantId: scope.tenantId, provider } }) as ConfiguredService | null;
  if (!existing && (!incomingConfig || !nonEmptyConfig(incomingConfig))) {
    throw new ApiError(400, 'Provider credentials are required for a new configuration.');
  }
  const currentConfig = existing ? loadExistingConfig(existing, kind) : {};
  const mergedConfig = incomingConfig ? mergeProviderConfig(currentConfig, incomingConfig) : currentConfig;
  if (!nonEmptyConfig(mergedConfig)) throw new ApiError(400, 'Provider credentials are required.');
  const encryptedConfig = encryptProviderConfig(scope.tenantId, kind, provider, mergedConfig);

  const common = { providerConfig: encryptedConfig };
  let result: ConfiguredService;
  if (existing) {
    const updated = await delegate.updateMany({
      where: { id: existing.id, tenantId: scope.tenantId, updatedAt: existing.updatedAt },
      data: kind === 'EMAIL'
        ? { ...common, senderEmail: sender.trim(), senderName: senderName?.trim() || null }
        : { ...common, senderPhoneOrId: sender.trim() },
    });
    if (updated.count !== 1) throw new ApiError(409, 'Provider settings changed concurrently. Reload and retry.');
    const reloaded = await delegate.findFirst({ where: { id: existing.id, tenantId: scope.tenantId } });
    if (!reloaded) throw new ApiError(409, 'Provider settings changed concurrently. Reload and retry.');
    result = reloaded as ConfiguredService;
  } else {
    result = await delegate.create({
        data: kind === 'EMAIL'
          ? { ...common, tenantId: scope.tenantId, provider, senderEmail: sender.trim(), senderName: senderName?.trim() || null, createdBy: scope.userId }
          : { ...common, tenantId: scope.tenantId, provider, senderPhoneOrId: sender.trim(), createdBy: scope.userId },
      }) as ConfiguredService;
  }
  res.status(existing ? 200 : 201).json({ success: true, data: safeServiceProjection(result, kind) });
};

const toggleService = async (kind: ServiceKind, req: Request, res: Response): Promise<void> => {
  const { tenantId } = await resolveAuthorizedTenant(req);
  const existing = await findScopedService(kind, tenantId, routeParam(req, 'serviceId'));
  const updated = await providerDelegate(kind).updateMany({
    where: { id: existing.id, tenantId, updatedAt: existing.updatedAt },
    data: { isActive: !existing.isActive },
  });
  if (updated.count !== 1) throw new ApiError(409, 'Provider settings changed concurrently. Reload and retry.');
  const reloaded = await findScopedService(kind, tenantId, existing.id);
  res.status(200).json({ success: true, data: safeServiceProjection(reloaded, kind) });
};

const deleteService = async (kind: ServiceKind, req: Request, res: Response): Promise<void> => {
  const { tenantId } = await resolveAuthorizedTenant(req);
  const existing = await findScopedService(kind, tenantId, routeParam(req, 'serviceId'));
  const deleted = await providerDelegate(kind).deleteMany({ where: { id: existing.id, tenantId } });
  if (deleted.count !== 1) throw new ApiError(409, 'Provider settings changed concurrently. Reload and retry.');
  res.status(200).json({ success: true, message: 'Notification service removed.' });
};

const removeSecret = async (kind: ServiceKind, req: Request, res: Response): Promise<void> => {
  const { tenantId } = await resolveAuthorizedTenant(req);
  const row = await findScopedService(kind, tenantId, routeParam(req, 'serviceId'));
  const config = loadExistingConfig(row, kind);
  const field = routeParam(req, 'field');
  if (!Object.prototype.hasOwnProperty.call(config, field)) throw new ApiError(404, 'Provider secret field not found.');
  let updatedConfig: JsonRecord;
  try {
    updatedConfig = removeProviderSecretField(config, field);
  } catch {
    throw new ApiError(400, 'The requested field is not a removable secret.');
  }
  const encrypted = encryptProviderConfig(tenantId, kind, row.provider, updatedConfig);
  const updated = await providerDelegate(kind).updateMany({
    where: { id: row.id, tenantId, updatedAt: row.updatedAt },
    data: { providerConfig: encrypted },
  });
  if (updated.count !== 1) throw new ApiError(409, 'Provider settings changed concurrently. Reload and retry.');
  const reloaded = await findScopedService(kind, tenantId, row.id);
  res.status(200).json({ success: true, data: safeServiceProjection(reloaded, kind) });
};

const prepareTest = async (kind: ServiceKind, req: Request, res: Response): Promise<void> => {
  const { tenantId } = await resolveAuthorizedTenant(req);
  const destination = kind === 'EMAIL' ? req.body?.testEmail : req.body?.testPhone;
  if (typeof destination !== 'string' || destination.trim().length === 0 || destination.length > 320) {
    throw new ApiError(400, kind === 'EMAIL' ? 'A valid test email is required.' : 'A valid test phone is required.');
  }
  const row = await findScopedService(kind, tenantId, routeParam(req, 'serviceId'));
  if (!row.isActive) throw new ApiError(409, 'Notification service is inactive.');
  if (!isEncryptedProviderConfig(row.providerConfig)) {
    throw new ApiError(503, 'Provider credentials require secure migration before use.');
  }
  const config = decryptProviderConfig(tenantId, kind, row.provider, row.providerConfig);
  if (!nonEmptyConfig(config)) throw new ApiError(503, 'Provider credentials are not configured.');
  // No transport adapter is wired into this module today. Validate/decrypt only;
  // never send a real email or SMS from this configuration-preview endpoint.
  res.status(200).json({
    success: true,
    data: { status: 'PENDING', provider: row.provider, messageSent: false },
    message: 'Provider configuration is decryptable. No message was sent; a delivery adapter is not configured.',
  });
};

export class SportsNotificationServiceController {
  async getEmailServices(req: Request, res: Response, _next?: NextFunction) {
    try { await listServices('EMAIL', req, res); } catch (error) { catchSafe(res, error); }
  }
  async configureEmailService(req: Request, res: Response, _next?: NextFunction) {
    try { await configureService('EMAIL', req, res); } catch (error) { catchSafe(res, error); }
  }
  async toggleEmailService(req: Request, res: Response, _next?: NextFunction) {
    try { await toggleService('EMAIL', req, res); } catch (error) { catchSafe(res, error); }
  }
  async deleteEmailService(req: Request, res: Response, _next?: NextFunction) {
    try { await deleteService('EMAIL', req, res); } catch (error) { catchSafe(res, error); }
  }
  async removeEmailSecret(req: Request, res: Response, _next?: NextFunction) {
    try { await removeSecret('EMAIL', req, res); } catch (error) { catchSafe(res, error); }
  }
  async testEmailService(req: Request, res: Response, _next?: NextFunction) {
    try { await prepareTest('EMAIL', req, res); } catch (error) { catchSafe(res, error); }
  }
  async getSMSServices(req: Request, res: Response, _next?: NextFunction) {
    try { await listServices('SMS', req, res); } catch (error) { catchSafe(res, error); }
  }
  async configureSMSService(req: Request, res: Response, _next?: NextFunction) {
    try { await configureService('SMS', req, res); } catch (error) { catchSafe(res, error); }
  }
  async toggleSMSService(req: Request, res: Response, _next?: NextFunction) {
    try { await toggleService('SMS', req, res); } catch (error) { catchSafe(res, error); }
  }
  async deleteSMSService(req: Request, res: Response, _next?: NextFunction) {
    try { await deleteService('SMS', req, res); } catch (error) { catchSafe(res, error); }
  }
  async removeSMSSecret(req: Request, res: Response, _next?: NextFunction) {
    try { await removeSecret('SMS', req, res); } catch (error) { catchSafe(res, error); }
  }
  async testSMSService(req: Request, res: Response, _next?: NextFunction) {
    try { await prepareTest('SMS', req, res); } catch (error) { catchSafe(res, error); }
  }
}

export default new SportsNotificationServiceController();
