import { Router } from 'express';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceKnowledgeController } from './marketplace.knowledge.controller';
import { optionalAuth, requireAuth } from '../../middleware/auth';

const router = Router();

// Public marketplace discovery
router.get('/home-feed', MarketplaceController.getHomeFeed);
router.get('/properties', MarketplaceController.searchProperties);
router.get('/search', MarketplaceController.searchProperties);
router.get('/properties/:slug', MarketplaceController.getPropertyBySlug);
router.get('/properties/:slug/rooms', MarketplaceController.getAvailableRooms);
router.get('/properties/:slug/availability', MarketplaceController.getPropertyAvailability);
router.post('/properties/:slug/check-rates', MarketplaceController.checkRates);
router.post('/check-rates', MarketplaceController.checkRates);
router.get('/properties/:slug/reviews', MarketplaceController.getPropertyReviews);
router.get('/cities', MarketplaceController.getAvailableCities);
router.post('/promo/validate', MarketplaceController.validatePromo);
router.post('/validate-promo', MarketplaceController.validatePromo);
router.post('/newsletter', MarketplaceController.subscribeNewsletter);

// Public booking creation (with optional guest auth decoding)
router.post('/bookings', optionalAuth, MarketplaceController.createBooking);

// Unified Platform-Wide Marketplace AI Concierge & Booking Agent (Requires Auth so reservations link to guest account)
router.post('/chat', requireAuth, MarketplaceKnowledgeController.bookWithAgent);
router.post('/agent/book', requireAuth, MarketplaceKnowledgeController.bookWithAgent);
router.post('/properties/:propertyId/book-agent', requireAuth, MarketplaceKnowledgeController.bookWithAgent);
router.post('/properties/:propertyId/ask', optionalAuth, MarketplaceKnowledgeController.askPropertyConcierge);

// Phase 10: OpenAI Realtime WebRTC Voice AI Concierge (Requires Auth)
router.post('/voice/session', requireAuth, MarketplaceKnowledgeController.createVoiceSession);
router.post('/voice/context', requireAuth, MarketplaceKnowledgeController.getVoiceContextUpdate);
router.post('/voice/gate', requireAuth, MarketplaceKnowledgeController.gateVoiceTurn);
router.post('/voice/tool', requireAuth, MarketplaceKnowledgeController.executeVoiceTool);
router.post('/voice/log', requireAuth, MarketplaceKnowledgeController.logVoiceTurn);

export const marketplaceRoutes = router;
