import apiClient from './apiClient';
import type {
  EmailDetailResponse,
  EmailListResponse,
  EmailRecord,
  EmailStatus,
  ScheduleEmailsPayload,
  ScheduleEmailsResponse,
} from '../types/email';

export interface ListEmailsParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: EmailStatus;
  campaignId?: string;
}

export interface SearchEmailsParams {
  q?: string;
  status?: EmailStatus;
  campaignId?: string;
  page?: number;
  limit?: number;
}

export async function fetchScheduledEmails(
  params: ListEmailsParams = {},
): Promise<EmailListResponse> {
  const response = await apiClient.get<EmailListResponse>('/api/emails/scheduled', {
    params,
  });
  return response.data;
}

export async function fetchSentEmails(
  params: ListEmailsParams = {},
): Promise<EmailListResponse> {
  const response = await apiClient.get<EmailListResponse>('/api/emails/sent', {
    params,
  });
  return response.data;
}

export async function searchEmails(
  params: SearchEmailsParams = {},
): Promise<EmailListResponse> {
  const response = await apiClient.get<EmailListResponse>('/api/emails/search', {
    params,
  });
  return response.data;
}

export async function fetchEmailById(id: string): Promise<EmailRecord> {
  const response = await apiClient.get<EmailDetailResponse>(`/api/emails/${id}`);
  return response.data.data.email;
}

export async function scheduleEmails(
  payload: ScheduleEmailsPayload,
): Promise<ScheduleEmailsResponse> {
  if (payload.attachments && payload.attachments.length > 0) {
    const formData = new FormData();
    formData.append('recipients', JSON.stringify(payload.recipients));
    formData.append('subject', payload.subject);
    formData.append('bodyHtml', payload.bodyHtml);
    if (payload.bodyText) {
      formData.append('bodyText', payload.bodyText);
    }
    if (payload.campaignName) {
      formData.append('campaignName', payload.campaignName);
    }
    formData.append('scheduledAt', payload.scheduledAt);
    if (payload.delayBetweenEmailsMs !== undefined) {
      formData.append('delayBetweenEmailsMs', String(payload.delayBetweenEmailsMs));
    }
    if (payload.hourlyLimit !== undefined) {
      formData.append('hourlyLimit', String(payload.hourlyLimit));
    }
    if (payload.senderAccountId) {
      formData.append('senderAccountId', payload.senderAccountId);
    }
    for (const file of payload.attachments) {
      formData.append('attachments', file);
    }

    const response = await apiClient.post<ScheduleEmailsResponse>(
      '/api/emails/schedule',
      formData,
      {
        headers: { 'Content-Type': undefined },
      },
    );
    return response.data;
  }

  const response = await apiClient.post<ScheduleEmailsResponse>(
    '/api/emails/schedule',
    payload,
  );
  return response.data;
}

export async function cancelScheduledEmail(id: string): Promise<EmailRecord> {
  const response = await apiClient.delete<EmailDetailResponse>(`/api/emails/${id}`);
  return response.data.data.email;
}

export async function deleteSentEmail(id: string): Promise<void> {
  await apiClient.delete(`/api/emails/sent/${id}`);
}

export async function reindexEmails(): Promise<{ indexed: number }> {
  const response = await apiClient.post<{
    success: boolean;
    message: string;
    data: { indexed: number };
  }>('/api/emails/reindex');
  return response.data.data;
}
