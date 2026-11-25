/// <reference types="vite/client" />
import axios from 'axios';

const BACKEND_URL: string = import.meta.env.VITE_BACKEND_URL ?? 'http://localhost:5000';

const apiClient = axios.create({
  baseURL: BACKEND_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

apiClient.interceptors.request.use(
  (config) => {
    return config;
  },
  (error: unknown) => {
    return Promise.reject(error);
  },
);

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      console.error('[API] Request failed:', error.response?.status, error.message);
    }
    return Promise.reject(error);
  },
);

export default apiClient;
