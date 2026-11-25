// Shared TypeScript types for the frontend

export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  timestamp?: string;
}

export interface HealthStatus {
  success: boolean;
  message: string;
  timestamp: string;
}

export interface ServiceStatus {
  configured: boolean;
  status: 'connected' | 'disconnected' | 'not_configured';
}

export interface ReadinessStatus extends HealthStatus {
  services: {
    database: ServiceStatus;
    redis: ServiceStatus;
    elasticsearch: ServiceStatus;
  };
}
