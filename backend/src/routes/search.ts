import { Router } from 'express';
import { reindexUserEmails, searchEmails } from '../controllers/searchController';
import { requireAuth } from '../middleware/authMiddleware';

const router = Router();

router.use(requireAuth);

router.get('/search', searchEmails);
router.post('/reindex', reindexUserEmails);

export default router;
