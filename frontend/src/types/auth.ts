export interface User {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: string;
}

export interface AuthMeResponse {
  success: boolean;
  data: {
    user: User;
  };
}
