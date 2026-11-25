import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config/env';
import {
  disconnectSlack,
  exchangeSlackCode,
  getSlackAuthUrl,
  getSlackStatus,
  isSlackConfigured,
  saveSlackIntegration,
} from '../services/slackService';

function statesMatch(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function buildSlackRedirect(param: string, value: string): string {
  return `${config.frontendUrl}/dashboard?${param}=${encodeURIComponent(value)}`;
}

export function initiateSlackConnect(req: Request, res: Response): void {
  if (!isSlackConfigured()) {
    if (req.accepts(['html', 'json']) === 'json') {
      res.status(503).json({
        success: false,
        message: 'Slack OAuth is not configured on the server.',
      });
      return;
    }
    res.redirect(buildSlackRedirect('slackError', 'slack_not_configured'));
    return;
  }

  const state = crypto.randomBytes(32).toString('hex');
  req.session.slackOAuthState = state;
  req.session.save((err) => {
    if (err) {
      res.redirect(buildSlackRedirect('slackError', 'session_error'));
      return;
    }
    res.redirect(getSlackAuthUrl(state));
  });
}

export async function handleSlackCallback(req: Request, res: Response): Promise<void> {
  const oauthError = req.query['error'];
  if (typeof oauthError === 'string' && oauthError.length > 0) {
    res.redirect(buildSlackRedirect('slackError', oauthError));
    return;
  }

  const userId = req.session?.userId;
  if (!userId) {
    res.redirect(buildSlackRedirect('slackError', 'unauthenticated'));
    return;
  }

  const code = req.query['code'];
  const state = req.query['state'];
  const expectedState = req.session.slackOAuthState;
  delete req.session.slackOAuthState;

  if (
    typeof code !== 'string' ||
    !code ||
    typeof state !== 'string' ||
    !expectedState ||
    !statesMatch(state, expectedState)
  ) {
    res.redirect(buildSlackRedirect('slackError', 'invalid_state'));
    return;
  }

  try {
    const tokenData = await exchangeSlackCode(code);
    await saveSlackIntegration(userId, tokenData);
    res.redirect(buildSlackRedirect('slack', 'connected'));
  } catch (error) {
    console.error('[Slack] OAuth callback failed:', error);
    res.redirect(buildSlackRedirect('slackError', 'slack_oauth_failed'));
  }
}

export async function getStatus(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const status = await getSlackStatus(req.user!.id);
    res.status(200).json({ success: true, data: status });
  } catch (error) {
    next(error);
  }
}

export async function disconnect(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await disconnectSlack(req.user!.id);
    res.status(200).json({
      success: true,
      message: 'Slack integration disconnected',
    });
  } catch (error) {
    next(error);
  }
}

export async function reconnect(req: Request, res: Response): Promise<void> {
  await disconnectSlack(req.user!.id);
  if (!isSlackConfigured()) {
    res.status(503).json({
      success: false,
      message: 'Slack OAuth is not configured on the server.',
    });
    return;
  }

  const state = crypto.randomBytes(32).toString('hex');
  req.session.slackOAuthState = state;
  req.session.save((err) => {
    if (err) {
      res.status(500).json({ success: false, message: 'Failed to save session state' });
      return;
    }
    res.status(200).json({
      success: true,
      data: { authUrl: getSlackAuthUrl(state) },
    });
  });
}
