import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config/env';
import {
  findOrCreateGoogleUser,
  getGoogleAuthUrl,
  isGoogleOAuthConfigured,
  verifyGoogleCallbackCode,
} from '../services/authService';

function buildLoginErrorRedirect(errorCode: string): string {
  return `${config.frontendUrl}/login?error=${encodeURIComponent(errorCode)}`;
}

function statesMatch(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function initiateGoogleAuth(req: Request, res: Response): void {
  if (!isGoogleOAuthConfigured()) {
    if (req.accepts(['html', 'json']) === 'json') {
      res.status(503).json({
        success: false,
        message: 'Google OAuth is not configured on the server.',
      });
      return;
    }
    res.redirect(buildLoginErrorRedirect('oauth_not_configured'));
    return;
  }

  const state = crypto.randomBytes(32).toString('hex');
  req.session.oauthState = state;
  req.session.save((err) => {
    if (err) {
      console.error('[Auth] Failed to save OAuth state to session:', err);
      res.redirect(buildLoginErrorRedirect('session_error'));
      return;
    }
    const authUrl = getGoogleAuthUrl(state);
    res.redirect(authUrl);
  });
}

export async function handleGoogleCallback(req: Request, res: Response): Promise<void> {
  const oauthError = req.query['error'];
  if (typeof oauthError === 'string' && oauthError.length > 0) {
    res.redirect(buildLoginErrorRedirect(oauthError));
    return;
  }

  if (!isGoogleOAuthConfigured()) {
    res.redirect(buildLoginErrorRedirect('oauth_not_configured'));
    return;
  }

  const code = req.query['code'];
  const state = req.query['state'];
  const expectedState = req.session.oauthState;

  // Clear state immediately to prevent replay
  delete req.session.oauthState;

  if (
    typeof code !== 'string' ||
    !code ||
    typeof state !== 'string' ||
    !expectedState ||
    !statesMatch(state, expectedState)
  ) {
    res.redirect(buildLoginErrorRedirect('invalid_state'));
    return;
  }

  try {
    const profile = await verifyGoogleCallbackCode(code);
    const user = await findOrCreateGoogleUser(profile);

    req.session.regenerate((regenErr) => {
      if (regenErr) {
        console.error('[Auth] Session regeneration failed:', regenErr);
        res.redirect(buildLoginErrorRedirect('session_error'));
        return;
      }

      req.session.userId = user.id;
      req.session.save((saveErr) => {
        if (saveErr) {
          console.error('[Auth] Failed to save authenticated session:', saveErr);
          res.redirect(buildLoginErrorRedirect('session_error'));
          return;
        }
        res.redirect(`${config.frontendUrl}/dashboard`);
      });
    });
  } catch (error) {
    console.error('[Auth] Google OAuth callback failed:', error);
    res.redirect(buildLoginErrorRedirect('oauth_failed'));
  }
}

export function getMe(req: Request, res: Response): void {
  if (!req.user) {
    res.status(401).json({
      success: false,
      message: 'Authentication required.',
    });
    return;
  }

  res.status(200).json({
    success: true,
    data: {
      user: req.user,
    },
  });
}

export function logout(req: Request, res: Response, next: NextFunction): void {
  if (!req.session) {
    res.clearCookie(config.session.cookieName);
    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
    return;
  }

  req.session.destroy((err) => {
    if (err) {
      next(err);
      return;
    }

    res.clearCookie(config.session.cookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
    });

    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  });
}
