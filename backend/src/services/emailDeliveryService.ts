import fs from 'fs/promises';
import nodemailer, { type Transporter } from 'nodemailer';
import { UnrecoverableError } from 'bullmq';
import { config } from '../config/env';
import { resolveSafeAttachmentPath } from './attachmentService';
import { AppError } from '../utils/AppError';

export interface EmailAttachmentPayload {
  filename: string;
  storageKey: string;
  contentType: string;
}

export interface EmailDeliveryPayload {
  scheduledEmailId: string;
  recipientEmail: string;
  recipientName: string | null;
  subject: string;
  bodyHtml: string;
  bodyText: string | null;
  senderAccountId: string | null;
  senderEmail?: string | null;
  senderName?: string | null;
  attachments?: EmailAttachmentPayload[];
}

export interface EmailDeliveryResult {
  messageId: string;
  acceptedAt: Date;
  previewUrl?: string | null;
}

export interface EmailDeliveryProvider {
  sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult>;
}

const PLACEHOLDER_PREFIX = 'your_ethereal_';

export function isEtherealConfigured(): boolean {
  const { host, port, user, password } = config.ethereal;
  return (
    Boolean(host) &&
    Number.isFinite(port) &&
    port > 0 &&
    Boolean(user) &&
    Boolean(password) &&
    !user.startsWith(PLACEHOLDER_PREFIX) &&
    !password.startsWith(PLACEHOLDER_PREFIX)
  );
}

interface SmtpErrorLike extends Error {
  code?: string;
  responseCode?: number;
}

function isPermanentAuthError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const smtpErr = error as SmtpErrorLike;
  return (
    smtpErr.code === 'EAUTH' ||
    smtpErr.responseCode === 535 ||
    smtpErr.responseCode === 530
  );
}

function sanitizeDisplayName(name: string | null | undefined): string {
  if (!name) {
    return '';
  }
  return name.replace(/[\r\n"]/g, '').trim();
}

export class EtherealSmtpDeliveryProvider implements EmailDeliveryProvider {
  private transporter: Transporter | null = null;
  private cachedKey = '';

  constructor(private readonly injectedTransporter?: Transporter) {}

  private getTransporter(): Transporter {
    if (this.injectedTransporter) {
      return this.injectedTransporter;
    }

    if (!isEtherealConfigured()) {
      throw new UnrecoverableError(
        'Ethereal SMTP credentials are not configured (ETHEREAL_USER / ETHEREAL_PASSWORD)',
      );
    }

    const { host, port, user, password } = config.ethereal;
    const key = `${host}:${port}:${user}`;

    if (!this.transporter || this.cachedKey !== key) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: {
          user,
          pass: password,
        },
      });
      this.cachedKey = key;
    }

    return this.transporter;
  }

  async sendEmail(payload: EmailDeliveryPayload): Promise<EmailDeliveryResult> {
    const transporter = this.getTransporter();
    const fromEmail = payload.senderEmail ?? config.ethereal.user;
    if (!fromEmail) {
      throw new UnrecoverableError('Sender email address is missing');
    }
    const fromName = sanitizeDisplayName(payload.senderName ?? config.ethereal.fromName);
    const toName = sanitizeDisplayName(payload.recipientName);
    const from = fromName ? `"${fromName}" <${fromEmail}>` : fromEmail;
    const to = toName
      ? `"${toName}" <${payload.recipientEmail}>`
      : payload.recipientEmail;

    const resolvedAttachments: Array<{
      filename: string;
      path: string;
      contentType: string;
    }> = [];

    if (payload.attachments && payload.attachments.length > 0) {
      for (const att of payload.attachments) {
        let safePath: string;
        try {
          safePath = resolveSafeAttachmentPath(att.storageKey);
          await fs.access(safePath);
        } catch {
          throw new UnrecoverableError(
            `Email attachment file is missing or inaccessible: ${att.filename}`,
          );
        }
        resolvedAttachments.push({
          filename: att.filename,
          path: safePath,
          contentType: att.contentType,
        });
      }
    }

    try {
      const info = await transporter.sendMail({
        from,
        to,
        subject: payload.subject,
        html: payload.bodyHtml,
        ...(payload.bodyText ? { text: payload.bodyText } : {}),
        ...(resolvedAttachments.length > 0 ? { attachments: resolvedAttachments } : {}),
      });

      const preview = nodemailer.getTestMessageUrl(info);
      return {
        messageId: info.messageId || `<${payload.scheduledEmailId}@ethereal.email>`,
        acceptedAt: new Date(),
        previewUrl: typeof preview === 'string' ? preview : null,
      };
    } catch (error) {
      if (isPermanentAuthError(error)) {
        const msg = error instanceof Error ? error.message : 'SMTP authentication failed';
        throw new UnrecoverableError(`SMTP authentication failed: ${msg}`);
      }
      if (error instanceof AppError) {
        throw error;
      }
      throw error;
    }
  }
}

let activeDeliveryProvider: EmailDeliveryProvider = new EtherealSmtpDeliveryProvider();

export function getEmailDeliveryProvider(): EmailDeliveryProvider {
  return activeDeliveryProvider;
}

export function setEmailDeliveryProvider(provider: EmailDeliveryProvider): void {
  activeDeliveryProvider = provider;
}
