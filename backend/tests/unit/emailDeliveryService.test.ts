import { describe, it, expect, afterEach, vi } from 'vitest';
import nodemailer, { type Transporter } from 'nodemailer';
import { UnrecoverableError } from 'bullmq';
import { config } from '../../src/config/env';
import {
  EtherealSmtpDeliveryProvider,
  isEtherealConfigured,
} from '../../src/services/emailDeliveryService';

describe('EtherealSmtpDeliveryProvider - Unit Tests', () => {
  const originalEthereal = { ...config.ethereal };

  afterEach(() => {
    Object.assign(config.ethereal, originalEthereal);
    vi.restoreAllMocks();
  });

  const samplePayload = {
    scheduledEmailId: 'email-123',
    recipientEmail: 'recipient@example.com',
    recipientName: 'Recipient Name',
    subject: 'Test Subject',
    bodyHtml: '<p>Hello!</p>',
    bodyText: 'Hello!',
    senderAccountId: 'sender-1',
    senderEmail: 'custom-sender@example.com',
    senderName: 'Custom Sender',
  };

  it('should detect missing or placeholder Ethereal credentials', () => {
    (config.ethereal as { user: string }).user = 'your_ethereal_user_here';
    (config.ethereal as { password: string }).password = 'your_ethereal_password_here';
    expect(isEtherealConfigured()).toBe(false);

    (config.ethereal as { user: string }).user = 'ethereal-user@ethereal.email';
    (config.ethereal as { password: string }).password = 'ethereal-pass';
    expect(isEtherealConfigured()).toBe(true);
  });

  it('should throw UnrecoverableError when Ethereal credentials are not configured', async () => {
    (config.ethereal as { user: string }).user = '';
    (config.ethereal as { password: string }).password = '';

    const provider = new EtherealSmtpDeliveryProvider();
    await expect(provider.sendEmail(samplePayload)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it('should send email with configured sender and return messageId + previewUrl', async () => {
    const sendMail = vi.fn().mockResolvedValueOnce({
      messageId: '<smtp-msg-1@ethereal.email>',
    });
    const fakeTransporter = { sendMail } as unknown as Transporter;
    vi.spyOn(nodemailer, 'getTestMessageUrl').mockReturnValueOnce(
      'https://ethereal.email/message/abc123',
    );

    const provider = new EtherealSmtpDeliveryProvider(fakeTransporter);
    const result = await provider.sendEmail(samplePayload);

    expect(sendMail).toHaveBeenCalledWith({
      from: '"Custom Sender" <custom-sender@example.com>',
      to: '"Recipient Name" <recipient@example.com>',
      subject: 'Test Subject',
      html: '<p>Hello!</p>',
      text: 'Hello!',
    });
    expect(result.messageId).toBe('<smtp-msg-1@ethereal.email>');
    expect(result.previewUrl).toBe('https://ethereal.email/message/abc123');
  });

  it('should wrap EAUTH / 535 invalid credentials errors as UnrecoverableError', async () => {
    const authErr = Object.assign(new Error('Invalid login: 535 Authentication failed'), {
      code: 'EAUTH',
      responseCode: 535,
    });
    const fakeTransporter = {
      sendMail: vi.fn().mockRejectedValueOnce(authErr),
    } as unknown as Transporter;

    const provider = new EtherealSmtpDeliveryProvider(fakeTransporter);
    await expect(provider.sendEmail(samplePayload)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it('should rethrow transient SMTP errors so BullMQ can retry with backoff', async () => {
    const transientErr = Object.assign(new Error('Connection timeout'), {
      code: 'ETIMEDOUT',
    });
    const fakeTransporter = {
      sendMail: vi.fn().mockRejectedValueOnce(transientErr),
    } as unknown as Transporter;

    const provider = new EtherealSmtpDeliveryProvider(fakeTransporter);
    const err = await provider.sendEmail(samplePayload).catch((e: unknown) => e);
    expect(err).toBe(transientErr);
    expect(err).not.toBeInstanceOf(UnrecoverableError);
  });

  it('should sanitize CR/LF and quotes from senderName and recipientName to prevent header injection', async () => {
    const sendMail = vi.fn().mockResolvedValueOnce({
      messageId: '<sanitized-msg>',
    });
    const fakeTransporter = { sendMail } as unknown as Transporter;

    const provider = new EtherealSmtpDeliveryProvider(fakeTransporter);
    await provider.sendEmail({
      ...samplePayload,
      senderName: 'Evil\r\nBcc: attacker@evil.com"',
      recipientName: 'User\nName"',
    });

    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"EvilBcc: attacker@evil.com" <custom-sender@example.com>',
        to: '"UserName" <recipient@example.com>',
      }),
    );
  });
});
