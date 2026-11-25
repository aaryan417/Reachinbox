import { z } from 'zod';
import { EmailStatus } from '@prisma/client';

export const recipientSchema = z.object({
  email: z.string().trim().email('Invalid recipient email address'),
  name: z.string().trim().min(1).max(200).optional(),
});

export const scheduleEmailsSchema = z.object({
  recipients: z
    .array(recipientSchema)
    .min(1, 'At least one recipient is required')
    .max(1000, 'Cannot schedule more than 1000 recipients per request'),
  subject: z
    .string()
    .trim()
    .min(1, 'Subject is required')
    .max(500, 'Subject must be at most 500 characters'),
  bodyHtml: z.string().trim().min(1, 'Email body (bodyHtml) is required'),
  bodyText: z.string().trim().optional(),
  campaignName: z.string().trim().min(1).max(200).optional(),
  scheduledAt: z
    .string()
    .datetime({ message: 'scheduledAt must be a valid ISO 8601 date' }),
  delayBetweenEmailsMs: z
    .number()
    .int('delayBetweenEmailsMs must be an integer')
    .min(0, 'delayBetweenEmailsMs cannot be negative')
    .max(3_600_000, 'delayBetweenEmailsMs cannot exceed 1 hour')
    .optional(),
  hourlyLimit: z
    .number()
    .int('hourlyLimit must be an integer')
    .min(1, 'hourlyLimit must be at least 1')
    .max(10_000, 'hourlyLimit cannot exceed 10,000')
    .optional(),
  senderAccountId: z.string().uuid('senderAccountId must be a valid UUID').optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(1, 'idempotencyKey cannot be empty')
    .max(255, 'idempotencyKey must be at most 255 characters')
    .optional(),
});

const baseListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(200).optional(),
  campaignId: z.string().uuid('campaignId must be a valid UUID').optional(),
  senderAccountId: z.string().uuid('senderAccountId must be a valid UUID').optional(),
});

export const listScheduledQuerySchema = baseListQuerySchema.extend({
  status: z
    .enum([
      EmailStatus.PENDING,
      EmailStatus.QUEUED,
      EmailStatus.SENDING,
      EmailStatus.RATE_LIMITED,
    ])
    .optional(),
});

export const listSentQuerySchema = baseListQuerySchema.extend({
  status: z.enum([EmailStatus.SENT, EmailStatus.FAILED]).optional(),
});

export const emailIdParamSchema = z.object({
  id: z.string().uuid('Email ID must be a valid UUID'),
});

export type ScheduleEmailsInput = z.infer<typeof scheduleEmailsSchema>;
export type ListScheduledQuery = z.infer<typeof listScheduledQuerySchema>;
export type ListSentQuery = z.infer<typeof listSentQuerySchema>;
