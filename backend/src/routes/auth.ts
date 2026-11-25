import { Router } from 'express';
import {
  getMe,
  handleGoogleCallback,
  initiateGoogleAuth,
  logout,
} from '../controllers/authController';
import { requireAuth } from '../middleware/authMiddleware';

const router = Router();

router.get('/google', initiateGoogleAuth);
router.get('/google/callback', handleGoogleCallback);
router.get('/me', requireAuth, getMe);
router.post('/logout', logout);

export default router;
