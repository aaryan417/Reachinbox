import { Router } from 'express';
import {
  disconnect,
  getStatus,
  handleSlackCallback,
  initiateSlackConnect,
  reconnect,
} from '../controllers/slackController';
import { requireAuth } from '../middleware/authMiddleware';

const router = Router();

router.get('/connect', requireAuth, initiateSlackConnect);
router.get('/callback', handleSlackCallback);
router.get('/status', requireAuth, getStatus);
router.post('/disconnect', requireAuth, disconnect);
router.post('/reconnect', requireAuth, reconnect);

export default router;
