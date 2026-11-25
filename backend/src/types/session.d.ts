import 'express-session';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: Date;
}

declare module 'express-session' {
  interface SessionData {
    userId?: string;
    oauthState?: string;
    slackOAuthState?: string;
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
