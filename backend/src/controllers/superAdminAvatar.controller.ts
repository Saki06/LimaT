import { randomUUID } from 'crypto';
import { Response } from 'express';
import { pipeline } from 'stream/promises';
import { prisma } from '../config/prisma';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { assertPrivateStorageConfigured, getPrivateObject, putPrivateObject } from '../services/privateFileStorage.service';

const avatarPrefix = '/api/super-admin/avatars/';
const avatarTypes: Record<string, { extension: string; mime: string }> = {
  'image/jpeg': { extension: 'jpg', mime: 'image/jpeg' },
  'image/png': { extension: 'png', mime: 'image/png' },
  'image/webp': { extension: 'webp', mime: 'image/webp' },
};

const detectImageMime = (buffer: Buffer): string | null => {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
};

export const uploadSuperAdminAvatarController = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  const uploadedFile = req.file;
  if (!uploadedFile?.buffer) {
    res.status(400).json({ success: false, message: 'Please upload an avatar image.' });
    return;
  }

  const detectedMime = detectImageMime(uploadedFile.buffer);
  if (!detectedMime || detectedMime !== uploadedFile.mimetype || !avatarTypes[detectedMime]) {
    res.status(400).json({ success: false, message: 'Invalid image format. Use JPG, PNG or WebP.' });
    return;
  }

  const userId = req.user?.userId;
  if (!userId || req.user?.role !== 'SUPER_ADMIN') {
    res.status(403).json({ success: false, message: 'Not authorized.' });
    return;
  }

  let assetId = randomUUID();
  const storageKey = `global/super-admin-avatars/${randomUUID()}`;
  try {
    assertPrivateStorageConfigured();
    const user = await prisma.user.findFirst({
      where: { id: userId, role: 'SUPER_ADMIN' },
      select: { id: true, tenantId: true, avatarUrl: true },
    });
    if (!user) {
      res.status(404).json({ success: false, message: 'Profile not found.' });
      return;
    }

    await prisma.fileAsset.create({
      data: {
        id: assetId,
        tenantId: user.tenantId,
        uploaderId: userId,
        storageKey,
        originalFilename: `avatar.${avatarTypes[detectedMime].extension}`,
        verifiedMimeType: detectedMime,
        sizeBytes: uploadedFile.size,
        category: 'SUPER_ADMIN_AVATAR',
        entityType: 'SUPER_ADMIN_AVATAR',
        entityId: userId,
        status: 'PENDING',
      },
    });

    try {
      await putPrivateObject({ key: storageKey, body: uploadedFile.buffer, contentType: detectedMime });
    } catch {
      res.status(503).json({ success: false, message: 'Private file storage is unavailable. The upload was not completed.' });
      return;
    }

    const avatarUrl = `${avatarPrefix}${assetId}`;
    const oldAssetId = user.avatarUrl?.startsWith(avatarPrefix) ? user.avatarUrl.slice(avatarPrefix.length) : null;
    const updateResult = await prisma.$transaction(async (tx) => {
      await tx.fileAsset.update({ where: { id: assetId }, data: { status: 'AVAILABLE' } });
      const updated = await tx.user.updateMany({
        where: { id: userId, role: 'SUPER_ADMIN', avatarUrl: user.avatarUrl },
        data: { avatarUrl },
      });
      if (updated.count !== 1) throw new Error('AVATAR_CONFLICT');
      if (oldAssetId && /^[0-9a-f-]{36}$/i.test(oldAssetId)) {
        await tx.fileAsset.updateMany({
          where: { id: oldAssetId, uploaderId: userId, category: 'SUPER_ADMIN_AVATAR', status: 'AVAILABLE' },
          data: { status: 'DELETE_PENDING', entityId: null },
        });
      }
      return updated;
    });
    if (updateResult.count !== 1) throw new Error('AVATAR_CONFLICT');

    res.status(200).json({ success: true, message: 'Profile picture uploaded successfully.', data: { avatarUrl } });
  } catch (error) {
    if (error instanceof Error && error.message === 'AVATAR_CONFLICT') {
      res.status(409).json({ success: false, message: 'Profile picture changed. Please try again.' });
      return;
    }
    console.error('Super Admin avatar upload failed.');
    res.status(500).json({ success: false, message: 'Failed to upload profile picture.' });
  }
};

export const getSuperAdminAvatarController = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  const assetId = req.params.filename;
  const userId = req.user?.userId;
  if (!userId || req.user?.role !== 'SUPER_ADMIN' || typeof assetId !== 'string' || !/^[0-9a-f-]{36}$/i.test(assetId)) {
    res.status(404).json({ success: false, message: 'Profile picture not found.' });
    return;
  }

  try {
    const avatarUrl = `${avatarPrefix}${assetId}`;
    const [user, asset] = await Promise.all([
      prisma.user.findFirst({ where: { id: userId, role: 'SUPER_ADMIN', avatarUrl }, select: { id: true } }),
      prisma.fileAsset.findFirst({
        where: { id: assetId, uploaderId: userId, entityId: userId, category: 'SUPER_ADMIN_AVATAR', status: 'AVAILABLE', deletedAt: null },
      }),
    ]);
    if (!user || !asset) {
      res.status(404).json({ success: false, message: 'Profile picture not found.' });
      return;
    }

    const stream = await getPrivateObject(asset.storageKey);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', asset.verifiedMimeType);
    res.setHeader('Content-Length', String(asset.sizeBytes));
    res.setHeader('Content-Disposition', 'inline; filename="avatar"');
    await pipeline(stream, res);
  } catch {
    if (!res.headersSent) res.status(503).json({ success: false, message: 'Profile picture is temporarily unavailable.' });
    else res.destroy();
  }
};

export const removeSuperAdminAvatarController = async (
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> => {
  const userId = req.user?.userId;
  if (!userId || req.user?.role !== 'SUPER_ADMIN') {
    res.status(403).json({ success: false, message: 'Not authorized.' });
    return;
  }
  try {
    const user = await prisma.user.findFirst({ where: { id: userId, role: 'SUPER_ADMIN' }, select: { id: true, avatarUrl: true } });
    if (!user) {
      res.status(404).json({ success: false, message: 'Profile not found.' });
      return;
    }
    const assetId = user.avatarUrl?.startsWith(avatarPrefix) ? user.avatarUrl.slice(avatarPrefix.length) : null;
    await prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: userId, role: 'SUPER_ADMIN', avatarUrl: user.avatarUrl },
        data: { avatarUrl: null },
      });
      if (updated.count !== 1) throw new Error('AVATAR_CONFLICT');
      if (assetId && /^[0-9a-f-]{36}$/i.test(assetId)) {
        await tx.fileAsset.updateMany({
          where: { id: assetId, uploaderId: userId, category: 'SUPER_ADMIN_AVATAR', status: 'AVAILABLE' },
          data: { status: 'DELETE_PENDING', entityId: null },
        });
      }
    });
    res.status(200).json({ success: true, message: 'Profile picture removed successfully.', data: { avatarUrl: null } });
  } catch (error) {
    if (error instanceof Error && error.message === 'AVATAR_CONFLICT') {
      res.status(409).json({ success: false, message: 'Profile picture changed. Please try again.' });
      return;
    }
    console.error('Super Admin avatar removal failed.');
    res.status(500).json({ success: false, message: 'Failed to remove profile picture.' });
  }
};
