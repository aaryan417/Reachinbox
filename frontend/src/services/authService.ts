/// <reference types="vite/client" />
import axios from 'axios';
import apiClient from './apiClient';
import type { AuthMeResponse, User } from '../types/auth';

const BACKEND_URL: string = import.meta.env.VITE_BACKEND_URL ?? 'http://localhost:5000';

export function getGoogleLoginUrl(): string {
  return `${BACKEND_URL}/api/auth/google`;
}

export async function fetchCurrentUser(): Promise<User | null> {
  try {
    const response = await apiClient.get<AuthMeResponse>('/api/auth/me');
    return response.data.data.user;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      return null;
    }
    throw error;
  }
}

export async function logoutUser(): Promise<void> {
  await apiClient.post('/api/auth/logout');
}
