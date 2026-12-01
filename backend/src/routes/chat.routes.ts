import { Router } from 'express';
import {
  getChatContacts,
  getChatEligibility,
  getChatMessages,
  sendChatMessage,
} from '../controllers/chat.controller';
import { authenticateToken } from '../middlewares/auth.middleware';

const router = Router();

// All chat routes require authentication
router.use(authenticateToken);

router.get('/contacts', getChatContacts);
router.get('/eligibility/:partnerId', getChatEligibility);
router.get('/messages/:partnerId', getChatMessages);
router.post('/send', sendChatMessage);

export default router;
