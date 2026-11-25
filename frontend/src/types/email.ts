export type EmailStatus =
  'PENDING' | 'QUEUED' | 'SENDING' | 'SENT' | 'FAILED' | 'RATE_LIMITED' | 'CANCELLED';

export interface EmailSenderAccount {
  id: string;
  email: string;
  displayName?: string | null;
}

export interface EmailAttachmentMeta {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface EmailCampaignSummary {
  id: string;
  name: string;
  hourlyLimit?: number | null;
  delayBetweenEmailsMs?: number | null;
  attachments?: EmailAttachmentMeta[];
}

export interface EmailRecord {
  id: string;
  recipientEmail: string;
  recipientName?: string | null;
  subject: string;
  bodyHtml: string;
  bodyText?: string | null;
  status: EmailStatus;
  scheduledAt: string;
  sentAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  errorMessage?: string | null;
  messageId?: string | null;
  previewUrl?: string | null;
  senderAccount?: EmailSenderAccount | null;
  campaign?: EmailCampaignSummary | null;
  senderEmail?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface EmailListResponse {
  success: boolean;
  data: EmailRecord[];
  pagination: PaginationMeta;
}

export interface EmailDetailResponse {
  success: boolean;
  data: {
    email: EmailRecord;
  };
}

export interface ScheduleRecipient {
  email: string;
  name?: string;
}

export interface ScheduleEmailsPayload {
  recipients: ScheduleRecipient[];
  subject: string;
  bodyHtml: string;
  bodyText?: string;
  campaignName?: string;
  scheduledAt: string;
  delayBetweenEmailsMs?: number;
  hourlyLimit?: number;
  senderAccountId?: string;
  attachments?: File[];
}

export interface ScheduleEmailsResponse {
  success: boolean;
  message: string;
  data: {
    campaign: EmailCampaignSummary;
    scheduledEmails: EmailRecord[];
  };
}

export interface SlackStatus {
  configured: boolean;
  connected: boolean;
  teamName?: string | null;
  channelName?: string | null;
  channelId?: string | null;
}
