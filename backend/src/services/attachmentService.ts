import fs from 'fs/promises';
import path from 'path';
import { EmailStatus } from '@prisma/client';
import { prisma } from '../config/database';

export const ATTACHMENTS_DIR = path.resolve(
  __dirname,
  '..',
  '..',
  'uploads',
  'attachments',
);
export const MAX_ATTACHMENT_COUNT = 5;
export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per file

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xlsx',
]);

export interface UploadedAttachmentInput {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  storagePath: string;
}

export async function ensureAttachmentsDir(): Promise<void> {
  await fs.mkdir(ATTACHMENTS_DIR, { recursive: true });
}

export function isAllowedAttachment(originalName: string, mimeType: string): boolean {
  const ext = path.extname(originalName).toLowerCase();
  const normalizedMime = mimeType.toLowerCase().split(';')[0]?.trim() ?? '';
  return (
    ALLOWED_ATTACHMENT_EXTENSIONS.has(ext) &&
    ALLOWED_ATTACHMENT_MIME_TYPES.has(normalizedMime)
  );
}

export function sanitizeAttachmentFilename(originalName: string): string {
  const base = path
    .basename(originalName)
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/[^\x20-\x7e]/g, '_');
  return base.slice(0, 200) || 'attachment';
}

export function resolveSafeAttachmentPath(storageKey: string): string {
  const safeBase = path.basename(storageKey);
  const resolved = path.resolve(ATTACHMENTS_DIR, safeBase);
  if (!resolved.startsWith(ATTACHMENTS_DIR)) {
    throw new Error(`Unsafe attachment storage key: ${storageKey}`);
  }
  return resolved;
}

export async function removeFileSafe(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') {
      console.error(`[Attachments] Failed to delete file ${filePath}:`, error);
    }
  }
}

export async function cleanupUploadedFiles(
  files: Array<{ path?: string }>,
): Promise<void> {
  await Promise.all(
    files.filter((f) => Boolean(f.path)).map((f) => removeFileSafe(f.path as string)),
  );
}

const ACTIVE_EMAIL_STATUSES: EmailStatus[] = [
  EmailStatus.PENDING,
  EmailStatus.QUEUED,
  EmailStatus.SENDING,
  EmailStatus.RATE_LIMITED,
];

export async function cleanupCampaignAttachmentsIfDone(
  campaignId: string | null | undefined,
): Promise<number> {
  if (!campaignId) {
    return 0;
  }

  const remainingActive = await prisma.scheduledEmail.count({
    where: {
      campaignId,
      status: { in: ACTIVE_EMAIL_STATUSES },
    },
  });

  if (remainingActive > 0) {
    return 0;
  }

  const attachments = await prisma.emailAttachment.findMany({
    where: { campaignId },
    select: { storagePath: true },
  });

  await Promise.all(attachments.map((att) => removeFileSafe(att.storagePath)));
  return attachments.length;
}
