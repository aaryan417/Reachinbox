/// <reference types="vite/client" />
import apiClient from './apiClient';
import type { SlackStatus } from '../types/email';

const BACKEND_URL: string = import.meta.env.VITE_BACKEND_URL ?? 'http://localhost:5000';

export function getSlackConnectUrl(): string {
  return `${BACKEND_URL}/api/slack/connect`;
}

export async function fetchSlackStatus(): Promise<SlackStatus> {
  const response = await apiClient.get<{ success: boolean; data: SlackStatus }>(
    '/api/slack/status',
  );
  return response.data.data;
}

export async function disconnectSlack(): Promise<void> {
  await apiClient.post('/api/slack/disconnect');
}

export async function reconnectSlack(): Promise<{ redirectUrl?: string }> {
  const response = await apiClient.post<{
    success: boolean;
    data?: { redirectUrl?: string };
  }>('/api/slack/reconnect');
  return response.data.data ?? {};
}
