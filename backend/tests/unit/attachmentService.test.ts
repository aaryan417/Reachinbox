import fs from 'fs/promises';
import path from 'path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Transporter } from 'nodemailer';
import { UnrecoverableError } from 'bullmq';
import {
  ATTACHMENTS_DIR,
  ensureAttachmentsDir,
  isAllowedAttachment,
  removeFileSafe,
  resolveSafeAttachmentPath,
  sanitizeAttachmentFilename,
} from '../../src/services/attachmentService';
import { EtherealSmtpDeliveryProvider } from '../../src/services/emailDeliveryService';

describe('attachmentService & SMTP attachment delivery - Unit Tests', () => {
  const createdFiles: string[] = [];

  afterEach(async () => {
    for (const filePath of createdFiles.splice(0)) {
      await removeFileSafe(filePath);
    }
    vi.restoreAllMocks();
  });

  it('should validate allowed and disallowed attachment extensions and MIME types', () => {
    expect(isAllowedAttachment('resume.pdf', 'application/pdf')).toBe(true);
    expect(isAllowedAttachment('photo.png', 'image/png')).toBe(true);
    expect(isAllowedAttachment('leads.csv', 'text/csv')).toBe(true);

    expect(isAllowedAttachment('malware.exe', 'application/x-msdownload')).toBe(false);
    expect(isAllowedAttachment('script.js', 'application/javascript')).toBe(false);
    expect(isAllowedAttachment('fake.pdf', 'application/x-msdownload')).toBe(false);
  });

  it('should sanitize attachment filenames and resolve paths safely inside ATTACHMENTS_DIR', () => {
    expect(sanitizeAttachmentFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeAttachmentFilename('report<1>.pdf')).toBe('report_1_.pdf');

    const resolved = resolveSafeAttachmentPath('../outside/secret.pdf');
    expect(resolved.startsWith(ATTACHMENTS_DIR)).toBe(true);
    expect(path.basename(resolved)).toBe('secret.pdf');
  });

  it('should pass verified attachment paths to Nodemailer transporter.sendMail', async () => {
    await ensureAttachmentsDir();
    const storageKey = `unit-att-${Date.now()}.txt`;
    const filePath = path.join(ATTACHMENTS_DIR, storageKey);
    await fs.writeFile(filePath, 'hello attachment');
    createdFiles.push(filePath);

    const sendMail = vi.fn().mockResolvedValue({ messageId: '<msg-att-1@ethereal>' });
    const provider = new EtherealSmtpDeliveryProvider({
      sendMail,
    } as unknown as Transporter);

    const result = await provider.sendEmail({
      scheduledEmailId: 'e-1',
      recipientEmail: 'to@example.com',
      recipientName: 'Recipient',
      subject: 'With Attachment',
      bodyHtml: '<p>See attached</p>',
      bodyText: 'See attached',
      senderAccountId: null,
      senderEmail: 'from@example.com',
      senderName: 'Sender',
      attachments: [
        {
          filename: 'notes.txt',
          storageKey,
          contentType: 'text/plain',
        },
      ],
    });

    expect(result.messageId).toBe('<msg-att-1@ethereal>');
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [
          {
            filename: 'notes.txt',
            path: filePath,
            contentType: 'text/plain',
          },
        ],
      }),
    );
  });

  it('should throw UnrecoverableError when a scheduled attachment file is missing on disk', async () => {
    const sendMail = vi.fn();
    const provider = new EtherealSmtpDeliveryProvider({
      sendMail,
    } as unknown as Transporter);

    await expect(
      provider.sendEmail({
        scheduledEmailId: 'e-missing',
        recipientEmail: 'to@example.com',
        recipientName: null,
        subject: 'Missing File',
        bodyHtml: '<p>Missing</p>',
        bodyText: 'Missing',
        senderAccountId: null,
        senderEmail: 'from@example.com',
        senderName: 'Sender',
        attachments: [
          {
            filename: 'missing.pdf',
            storageKey: 'does-not-exist-123.pdf',
            contentType: 'application/pdf',
          },
        ],
      }),
    ).rejects.toBeInstanceOf(UnrecoverableError);

    expect(sendMail).not.toHaveBeenCalled();
  });
});
