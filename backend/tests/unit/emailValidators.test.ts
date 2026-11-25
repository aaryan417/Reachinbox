import { describe, it, expect } from 'vitest';
import { EmailStatus } from '@prisma/client';
import {
  emailIdParamSchema,
  listScheduledQuerySchema,
  listSentQuerySchema,
  scheduleEmailsSchema,
} from '../../src/validators/emailValidators';

describe('Email Validators - Unit Tests', () => {
  const validPayload = {
    recipients: [{ email: 'alice@example.com', name: 'Alice' }],
    subject: 'Welcome to ReachInbox',
    bodyHtml: '<p>Hello Alice!</p>',
    scheduledAt: '2026-12-01T10:00:00.000Z',
  };

  describe('scheduleEmailsSchema', () => {
    it('should accept a valid scheduling payload', () => {
      const result = scheduleEmailsSchema.safeParse(validPayload);
      expect(result.success).toBe(true);
    });

    it('should reject empty recipients array', () => {
      const result = scheduleEmailsSchema.safeParse({
        ...validPayload,
        recipients: [],
      });
      expect(result.success).toBe(false);
    });

    it('should reject invalid recipient email', () => {
      const result = scheduleEmailsSchema.safeParse({
        ...validPayload,
        recipients: [{ email: 'not-an-email' }],
      });
      expect(result.success).toBe(false);
    });

    it('should reject invalid ISO scheduledAt date', () => {
      const result = scheduleEmailsSchema.safeParse({
        ...validPayload,
        scheduledAt: 'tomorrow-morning',
      });
      expect(result.success).toBe(false);
    });

    it('should reject negative delayBetweenEmailsMs and zero hourlyLimit', () => {
      const negDelay = scheduleEmailsSchema.safeParse({
        ...validPayload,
        delayBetweenEmailsMs: -10,
      });
      expect(negDelay.success).toBe(false);

      const zeroHourly = scheduleEmailsSchema.safeParse({
        ...validPayload,
        hourlyLimit: 0,
      });
      expect(zeroHourly.success).toBe(false);
    });

    it('should reject non-UUID senderAccountId', () => {
      const result = scheduleEmailsSchema.safeParse({
        ...validPayload,
        senderAccountId: 'invalid-uuid',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('list query & param schemas', () => {
    it('should apply default pagination values and coerce strings', () => {
      const parsed = listScheduledQuerySchema.parse({ page: '2', limit: '15' });
      expect(parsed.page).toBe(2);
      expect(parsed.limit).toBe(15);

      const defaults = listScheduledQuerySchema.parse({});
      expect(defaults.page).toBe(1);
      expect(defaults.limit).toBe(20);
    });

    it('should reject invalid status for listSentQuerySchema', () => {
      const result = listSentQuerySchema.safeParse({ status: EmailStatus.PENDING });
      expect(result.success).toBe(false);
    });

    it('should validate UUID in emailIdParamSchema', () => {
      expect(
        emailIdParamSchema.safeParse({ id: '550e8400-e29b-41d4-a716-446655440000' })
          .success,
      ).toBe(true);
      expect(emailIdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
    });
  });
});
