import { Router } from 'express';
import healthRouter from './health';
import authRouter from './auth';
import slackRouter from './slack';
import searchRouter from './search';
import emailsRouter from './emails';

const router = Router();

router.use('/health', healthRouter);
router.use('/auth', authRouter);
router.use('/slack', slackRouter);
// Mount searchRouter before emailsRouter so /search and /reindex precede /:id
router.use('/emails', searchRouter);
router.use('/emails', emailsRouter);

export default router;
