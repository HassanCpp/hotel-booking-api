import { Router } from 'express';
import { GuestController } from './guest.controller';
import { requireAuth } from '../../middleware/auth';
import { requireRole } from '../../middleware/roleGuard';

const router = Router();

// Public guest registration
router.post('/register', GuestController.register);

// Authenticated guest endpoints (also accessible by staff/admins booking stays)
router.use(requireAuth, requireRole('GUEST', 'HOTEL_ADMIN', 'SUPER_ADMIN'));

router.get('/bookings', GuestController.getMyBookings);
router.get('/bookings/:id', GuestController.getBookingDetail);
router.post('/bookings/:id/cancel', GuestController.cancelBooking);
router.post('/bookings/:bookingId/review', GuestController.submitReview);

router.get('/profile', GuestController.getProfile);
router.patch('/profile', GuestController.updateProfile);

router.get('/saved-properties', GuestController.getSavedProperties);
router.post('/saved-properties/:propertyId', GuestController.saveProperty);
router.delete('/saved-properties/:propertyId', GuestController.unsaveProperty);

// Guest's own AI chat & voice history (strictly scoped to authenticated user)
router.get('/chats', GuestController.getMyChats);
router.get('/chats/:sessionId', GuestController.getMyChatDetail);
router.delete('/chats/:sessionId', GuestController.deleteMyChat);

export const guestRoutes = router;
