import { Router } from 'express';
import {
  cancelEmail,
  deleteSentEmailHandler,
  getEmailById,
  getScheduledEmails,
  getSentEmails,
  scheduleEmails,
} from '../controllers/emailController';
import { requireAuth } from '../middleware/authMiddleware';
import { uploadAttachmentsMiddleware } from '../middleware/uploadMiddleware';

const router = Router();

router.use(requireAuth);

router.post('/schedule', uploadAttachmentsMiddleware, scheduleEmails);
router.get('/scheduled', getScheduledEmails);
router.get('/sent', getSentEmails);
router.delete('/sent/:id', deleteSentEmailHandler);
router.get('/:id', getEmailById);
router.delete('/:id', cancelEmail);

export default router;
