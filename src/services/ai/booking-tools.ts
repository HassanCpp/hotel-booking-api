import { AsyncLocalStorage } from 'node:async_hooks';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { Types } from 'mongoose';
import { Property } from '../../models/Property';
import { RoomType } from '../../models/RoomType';
import { Booking } from '../../models/Booking';
import { User } from '../../models/User';
import { HotelAccount } from '../../models/HotelAccount';
import { Policy } from '../../models/Policy';
import { PromoCode } from '../../models/PromoCode';
import { checkAvailability, reserveRooms, releaseRooms } from '../../utils/availability';
import { calculateStayPricing, normalizeDate } from '../../utils/rateEngine';
import { generateBookingReference } from '../../utils/bookingReference';
import { sendBookingConfirmationEmail } from '../../utils/email';
import { logActivity } from '../../utils/logActivity';
import { expireAbandonedPendingBookings } from '../../utils/bookingExpiry';
import { RagPipelineService } from './rag-pipeline.service';

export interface BookingAuthContext {
  id?: string;
  email?: string;
  fullName?: string;
  role?: string;
  channel?: 'TEXT' | 'VOICE';
}

const bookingAuthStorage = new AsyncLocalStorage<BookingAuthContext | undefined>();

export function runWithBookingAuthContext<T>(
  authContext: BookingAuthContext | undefined,
  fn: () => Promise<T>
): Promise<T> {
  return bookingAuthStorage.run(authContext, fn);
}

export function getBookingAuthContext(): BookingAuthContext | undefined {
  return bookingAuthStorage.getStore();
}

/**
 * Resolves property by ObjectId, Slug, or Case-Insensitive Name
 */
export async function resolveProperty(propertyIdentifier?: string) {
  if (!propertyIdentifier || typeof propertyIdentifier !== 'string') return null;
  const clean = propertyIdentifier.trim();
  if (!clean) return null;

  if (Types.ObjectId.isValid(clean)) {
    const prop = await Property.findById(clean).lean();
    if (prop) return prop;
  }

  // Try by exact slug
  const bySlug = await Property.findOne({ slug: clean.toLowerCase() }).lean();
  if (bySlug) return bySlug;

  // Try by exact or substring name match (case-insensitive)
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return await Property.findOne({
    status: 'PUBLISHED',
    name: new RegExp(escaped, 'i'),
  }).lean();
}

/**
 * Tool 1: Discover Marketplace Properties (Cross-Property Catalog)
 */
export const discoverMarketplacePropertiesTool = tool(
  async ({ city, propertyType, amenity, maxPrice, query }) => {
    try {
      const activeHotels = await HotelAccount.find({ status: 'ACTIVE' })
        .select('_id currency')
        .lean();
      const activeHotelIds = activeHotels.map((h) => h._id);
      const currencyMap = new Map<string, string>(
        activeHotels.map((h) => [h._id.toString(), h.currency || 'PKR'])
      );

      const filter: Record<string, any> = {
        status: 'PUBLISHED',
        hotelAccountId: { $in: activeHotelIds },
      };

      if (city) {
        filter['address.city'] = new RegExp(city.trim(), 'i');
      }

      if (propertyType) {
        filter.propertyType = propertyType.toUpperCase().trim();
      }

      if (amenity) {
        filter.amenities = new RegExp(amenity.trim(), 'i');
      }

      if (query) {
        const qEscaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter['$or'] = [
          { name: new RegExp(qEscaped, 'i') },
          { description: new RegExp(qEscaped, 'i') },
          { 'address.city': new RegExp(qEscaped, 'i') },
          { 'address.country': new RegExp(qEscaped, 'i') },
        ];
      }

      const properties = await Property.find(filter)
        .select('name slug propertyType address coverImage amenities averageRating reviewCount hotelAccountId')
        .sort({ isFeaturedOnHome: -1, averageRating: -1, createdAt: -1 })
        .limit(maxPrice ? 25 : 8)
        .lean();

      const enrichList = async (list: any[]) => {
        if (list.length === 0) return [];
        const propIds = list.map((p) => p._id);
        const lowestRooms = await RoomType.aggregate([
          { $match: { propertyId: { $in: propIds }, isActive: true } },
          { $sort: { basePricePerNight: 1 } },
          {
            $group: {
              _id: '$propertyId',
              basePricePerNight: { $first: '$basePricePerNight' },
              name: { $first: '$name' },
            },
          },
        ]);
        const roomMap = new Map<string, { basePricePerNight: number; name: string }>(
          lowestRooms.map((r: any) => [r._id.toString(), r])
        );

        return list.map((p) => {
          const room = roomMap.get(p._id.toString());
          const currency =
            currencyMap.get(p.hotelAccountId?.toString() || '') || 'PKR';
          return {
            id: p._id.toString(),
            name: p.name,
            slug: p.slug,
            propertyType: p.propertyType,
            city: p.address.city,
            country: p.address.country,
            currency,
            startingPrice: room ? room.basePricePerNight : null,
            startingRoomName: room ? room.name : null,
            rating: p.averageRating,
            reviewCount: p.reviewCount,
            keyAmenities: p.amenities?.slice(0, 6),
          };
        });
      };

      if (!properties || properties.length === 0) {
        // Fallback: return active published properties if specific filter had 0 results
        const allProps = await Property.find({
          status: 'PUBLISHED',
          hotelAccountId: { $in: activeHotelIds },
        })
          .select('name slug propertyType address amenities averageRating reviewCount hotelAccountId')
          .sort({ isFeaturedOnHome: -1, averageRating: -1 })
          .limit(5)
          .lean();

        const enrichedFallback = await enrichList(allProps);
        return JSON.stringify({
          matchedCount: 0,
          message: `No published properties matched your exact criteria. Here are available platform properties:`,
          availableProperties: enrichedFallback,
        });
      }

      let enriched = await enrichList(properties);
      if (typeof maxPrice === 'number' && maxPrice > 0) {
        enriched = enriched
          .filter((p) => p.startingPrice !== null && p.startingPrice <= maxPrice)
          .slice(0, 8);
      }

      return JSON.stringify({
        totalResults: enriched.length,
        properties: enriched,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error discovering marketplace properties.' });
    }
  },
  {
    name: 'discover_marketplace_properties',
    description:
      'Search and list hotels/properties across the entire marketplace platform by city (e.g. Lahore, Tokyo, Dubai), property type (HOTEL, VILLA, RESORT), amenity (pool, wifi, pet friendly), or keyword.',
    schema: z.object({
      city: z.string().optional().describe('City name to filter stays (e.g. "Lahore", "Tokyo", "Dubai")'),
      propertyType: z.string().optional().describe('Property category (e.g. "HOTEL", "BOUTIQUE", "RESORT", "VILLA", "RYOKAN")'),
      amenity: z.string().optional().describe('Desired amenity (e.g. "Swimming Pool", "Pet Friendly", "Breakfast", "Gym", "Spa")'),
      maxPrice: z.number().optional().describe('Maximum nightly rate budget'),
      query: z.string().optional().describe('Search keyword or hotel name'),
    }),
  }
);

/**
 * Tool 2: Ask Property Policies RAG (Platform-Wide & Property-Specific)
 */
export const askPropertyPoliciesRAGTool = tool(
  async ({ question, propertyNameOrId }) => {
    try {
      let resolvedProp = null;
      if (propertyNameOrId) {
        resolvedProp = await resolveProperty(propertyNameOrId);
      }

      // Fast-path for Voice Realtime: return hydrated evidence snippets directly so the
      // Realtime model speaks grounded facts without paying for 2 extra serial LLM calls.
      const authCtx = getBookingAuthContext();
      if (authCtx?.channel === 'VOICE') {
        const evidence = await RagPipelineService.retrieveGroundedEvidence({
          propertyId: resolvedProp ? resolvedProp._id.toString() : undefined,
          hotelAccountId: resolvedProp?.hotelAccountId ? resolvedProp.hotelAccountId.toString() : undefined,
          propertyName: resolvedProp ? resolvedProp.name : 'All Marketplace Stays',
          query: question,
        });

        if (!evidence.found) {
          return JSON.stringify({
            propertyName: resolvedProp ? resolvedProp.name : 'Marketplace Platform Knowledge',
            found: false,
            answer: `No verified policy details were found regarding that for ${
              resolvedProp ? resolvedProp.name : 'this property'
            }. Politely advise the guest to confirm directly with the front desk upon arrival.`,
            confidence: 'FALLBACK',
            citations: [],
            latencyMs: evidence.latencyMs,
          });
        }

        return JSON.stringify({
          propertyName: resolvedProp ? resolvedProp.name : 'Marketplace Platform Knowledge',
          found: true,
          verifiedPolicyEvidence: evidence.evidenceText,
          instruction:
            'Answer concisely using ONLY the verifiedPolicyEvidence above. State exact fees, hours, and rules without meta-phrases.',
          confidence: evidence.confidence,
          citations: evidence.citations,
          latencyMs: evidence.latencyMs,
        });
      }

      const result = await RagPipelineService.ask({
        propertyId: resolvedProp ? resolvedProp._id.toString() : undefined,
        hotelAccountId: resolvedProp?.hotelAccountId ? resolvedProp.hotelAccountId.toString() : undefined,
        propertyName: resolvedProp ? resolvedProp.name : 'All Marketplace Stays',
        query: question,
      });

      return JSON.stringify({
        propertyName: resolvedProp ? resolvedProp.name : 'Marketplace Platform Knowledge',
        answer: result.answer,
        confidence: result.confidence,
        citations: result.citations,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error querying property policies.' });
    }
  },
  {
    name: 'ask_property_policies_rag',
    description:
      'Answers verified hotel policy and house rule questions (Wi-Fi passwords, pool hours, dining times, pet policies, parking fees, check-in schedules, cancellations) across all properties or for a specific property using the RAG knowledge base.',
    schema: z.object({
      question: z.string().describe('The specific policy, amenity, or rule question to query'),
      propertyNameOrId: z.string().optional().describe('Optional property name (e.g. "Milli Dorms"), slug, or ID if asking about a specific hotel'),
    }),
  }
);

/**
 * Tool 3: Check Room Availability
 */
export const checkRoomAvailabilityTool = tool(
  async ({ propertyIdOrName, checkIn, checkOut, adults = 1, children = 0, rooms = 1 }) => {
    try {
      const property = await resolveProperty(propertyIdOrName);
      if (!property) {
        return JSON.stringify({ error: `Could not identify property from "${propertyIdOrName}". Please specify the hotel name.` });
      }

      const adultCount = Math.max(1, adults);
      const hotel = await HotelAccount.findById(property.hotelAccountId)
        .select('currency')
        .lean();
      const hotelCurrency = hotel?.currency || 'PKR';

      const roomTypes = await RoomType.find({
        propertyId: property._id,
        isActive: true,
        'maxOccupancy.adults': { $gte: adultCount },
      })
        .sort({ basePricePerNight: 1 })
        .lean();

      if (!roomTypes || roomTypes.length === 0) {
        return JSON.stringify({
          propertyName: property.name,
          availableRooms: [],
          message: `No room types match capacity for ${adultCount} adult(s) at ${property.name}.`,
        });
      }

      const availabilityList = await Promise.all(
        roomTypes.map(async (rt) => {
          const avail = await checkAvailability({
            roomTypeId: rt._id,
            propertyId: property._id,
            checkIn,
            checkOut,
            requestedRooms: rooms,
          });

          let pricingSummary = null;
          if (avail.isAvailable) {
            try {
              pricingSummary = await calculateStayPricing({
                roomTypeId: rt._id,
                hotelAccountId: property.hotelAccountId,
                checkIn,
                checkOut,
                rooms,
              });
            } catch (pErr) {
              pricingSummary = { totalAmount: rt.basePricePerNight, currency: hotelCurrency };
            }
          }

          return {
            roomTypeId: rt._id.toString(),
            name: rt.name,
            code: rt.code,
            category: rt.category,
            bedding: rt.bedding,
            maxOccupancy: rt.maxOccupancy,
            isAvailable: avail.isAvailable,
            availableUnits: avail.minAvailableUnits,
            basePricePerNight: rt.basePricePerNight,
            totalStayPrice: pricingSummary ? pricingSummary.totalAmount : null,
            currency: pricingSummary ? pricingSummary.currency : hotelCurrency,
          };
        })
      );

      const availableOnly = availabilityList.filter((r) => r.isAvailable);

      return JSON.stringify({
        propertyName: property.name,
        propertyId: property._id.toString(),
        checkIn,
        checkOut,
        adults: adultCount,
        children,
        roomsRequested: rooms,
        totalAvailableOptions: availableOnly.length,
        options: availableOnly,
        soldOutOptions: availabilityList.filter((r) => !r.isAvailable).map((r) => r.name),
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error checking room availability.' });
    }
  },
  {
    name: 'check_room_availability',
    description:
      'Check real-time room availability, remaining units, and pricing for a hotel property across requested stay dates and occupancy.',
    schema: z.object({
      propertyIdOrName: z.string().describe('The property name (e.g. "Milli Dorms"), slug, or Mongo ObjectId'),
      checkIn: z.string().describe('Check-in date in YYYY-MM-DD format (e.g. 2026-11-25)'),
      checkOut: z.string().describe('Check-out date in YYYY-MM-DD format (e.g. 2026-11-27)'),
      adults: z.number().optional().default(1).describe('Number of adult guests'),
      children: z.number().optional().default(0).describe('Number of child guests'),
      rooms: z.number().optional().default(1).describe('Number of rooms requested'),
    }),
  }
);

/**
 * Tool 4: Calculate Stay Quote
 */
export const calculateStayQuoteTool = tool(
  async ({ propertyIdOrName, roomTypeId, checkIn, checkOut, rooms = 1, promoCode, addOns }) => {
    try {
      const property = await resolveProperty(propertyIdOrName);
      if (!property) {
        return JSON.stringify({ error: `Property not found for identifier "${propertyIdOrName}".` });
      }

      // If roomTypeId is not an ObjectId, attempt to find room by name in this property
      let roomType = null;
      if (Types.ObjectId.isValid(roomTypeId)) {
        roomType = await RoomType.findById(roomTypeId).lean();
      }
      if (!roomType) {
        roomType = await RoomType.findOne({
          propertyId: property._id,
          name: new RegExp(roomTypeId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        }).lean();
      }
      if (!roomType) {
        // Default to cheapest active room type if user just asked for a quote
        roomType = await RoomType.findOne({ propertyId: property._id, isActive: true })
          .sort({ basePricePerNight: 1 })
          .lean();
      }

      if (!roomType) {
        return JSON.stringify({ error: `Could not identify room type "${roomTypeId}" for ${property.name}.` });
      }

      const [pricing, policy] = await Promise.all([
        calculateStayPricing({
          roomTypeId: roomType._id,
          hotelAccountId: property.hotelAccountId,
          checkIn,
          checkOut,
          rooms,
          promoCode,
          addOns: addOns && addOns.length > 0 ? addOns.map((a) => ({ name: a, price: 0 })) : [],
        }),
        Policy.findOne({ propertyId: property._id }).lean(),
      ]);

      const dIn = normalizeDate(checkIn);
      const dOut = normalizeDate(checkOut);
      const nights = Math.max(1, Math.round((dOut.getTime() - dIn.getTime()) / (1000 * 60 * 60 * 24)));

      const deadlineHours = policy?.cancellationDeadlineHours ?? 48;
      const cancellationSummary =
        policy?.cancellationPolicy ||
        `Free cancellation up to ${deadlineHours} hours prior to check-in.`;

      return JSON.stringify({
        propertyName: property.name,
        roomTypeName: roomType.name,
        roomTypeId: roomType._id.toString(),
        checkIn,
        checkOut,
        nights,
        rooms,
        ratePerNight: pricing.ratePerNight,
        ratePlanName: pricing.ratePlanName || 'Standard Flexible Rate',
        roomTotal: pricing.roomTotal,
        taxes: pricing.taxes,
        taxRate: pricing.taxRate || 0.16,
        discount: pricing.discount || 0,
        promoCodeApplied: pricing.promoCode || null,
        totalAmount: pricing.totalAmount,
        currency: pricing.currency,
        cancellationPolicySummary: cancellationSummary,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error calculating stay quote.' });
    }
  },
  {
    name: 'calculate_stay_quote',
    description:
      'Calculates exact stay pricing quote including base nightly rates, active rate plans, taxes (16%), promo code discounts, and stay totals.',
    schema: z.object({
      propertyIdOrName: z.string().describe('Property name (e.g. "Milli Dorms"), slug, or ID'),
      roomTypeId: z.string().describe('Room type name or ObjectId to quote'),
      checkIn: z.string().describe('Check-in date YYYY-MM-DD'),
      checkOut: z.string().describe('Check-out date YYYY-MM-DD'),
      rooms: z.number().optional().default(1).describe('Number of rooms to quote'),
      promoCode: z.string().optional().describe('Optional promotional discount coupon code (e.g. SUMMER2026)'),
      addOns: z.array(z.string()).optional().describe('Optional add-ons (e.g. ["Airport Chauffeur", "Breakfast Buffet"])'),
    }),
  }
);

/**
 * Tool 5: Execute Reservation
 */
export const executeReservationTool = tool(
  async ({
    propertyIdOrName,
    roomTypeId,
    checkIn,
    checkOut,
    adults = 1,
    children = 0,
    rooms = 1,
    guest,
    promoCode,
    specialRequests,
    idempotencyKey,
  }) => {
    try {
      expireAbandonedPendingBookings().catch(() => {});

      const property = await resolveProperty(propertyIdOrName);
      if (!property) {
        return JSON.stringify({ error: `Property not found for identifier "${propertyIdOrName}".` });
      }
      if (property.status !== 'PUBLISHED') {
        return JSON.stringify({ error: `"${property.name}" is currently not available for reservations.` });
      }

      const hotel = await HotelAccount.findById(property.hotelAccountId).lean();
      if (!hotel || hotel.status !== 'ACTIVE') {
        return JSON.stringify({ error: `"${property.name}" is currently not accepting reservations.` });
      }

      // Validate dates strictly (critical for voice ASR date mishearings)
      const dIn = normalizeDate(checkIn);
      const dOut = normalizeDate(checkOut);
      const today = normalizeDate(new Date());
      if (isNaN(dIn.getTime()) || isNaN(dOut.getTime())) {
        return JSON.stringify({ error: 'Invalid check-in or check-out date format. Please use YYYY-MM-DD.' });
      }
      if (dIn < today) {
        return JSON.stringify({
          error: `Check-in date (${dIn.toISOString().split('T')[0]}) cannot be in the past. Please confirm upcoming dates.`,
        });
      }
      if (dOut <= dIn) {
        return JSON.stringify({ error: 'Check-out date must be strictly after check-in date.' });
      }
      const nights = Math.round((dOut.getTime() - dIn.getTime()) / (1000 * 60 * 60 * 24));
      if (nights < 1) {
        return JSON.stringify({ error: 'A minimum stay of 1 night is required.' });
      }

      let roomType = null;
      if (Types.ObjectId.isValid(roomTypeId)) {
        roomType = await RoomType.findOne({ _id: roomTypeId, propertyId: property._id, isActive: true });
      }
      if (!roomType) {
        roomType = await RoomType.findOne({
          propertyId: property._id,
          isActive: true,
          name: new RegExp(roomTypeId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        });
      }
      if (!roomType) {
        roomType = await RoomType.findOne({ propertyId: property._id, isActive: true })
          .sort({ basePricePerNight: 1 });
      }

      if (!roomType || !roomType.isActive) {
        return JSON.stringify({ error: `Active room type "${roomTypeId}" not found for ${property.name}.` });
      }

      const roomCount = Math.max(1, rooms || 1);
      const adultCount = Math.max(1, adults || 1);
      const childCount = Math.max(0, children || 0);
      const maxAdults = (roomType.maxOccupancy?.adults || 2) * roomCount;
      const maxChildren = (roomType.maxOccupancy?.children || 0) * roomCount;
      const totalCapacity = maxAdults + maxChildren;
      if (adultCount > maxAdults || adultCount + childCount > totalCapacity) {
        return JSON.stringify({
          error: `Requested guests (${adultCount} adults, ${childCount} children) exceed maximum capacity of ${totalCapacity} guests (${maxAdults} adults max) for ${roomCount} "${roomType.name}" room(s).`,
        });
      }

      const idKey = idempotencyKey || `agent-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const existingBooking = await Booking.findOne({ idempotencyKey: idKey }).lean();
      if (existingBooking) {
        return JSON.stringify({
          success: true,
          isDuplicate: true,
          bookingReference: existingBooking.bookingReference,
          status: existingBooking.status,
          totalAmount: existingBooking.pricing.totalAmount,
          currency: existingBooking.pricing.currency,
          voucherUrl: `/guest/bookings/${existingBooking._id}/voucher`,
          message: 'Booking already existed with this idempotency key and has been safely returned.',
        });
      }

      // Verify availability
      const avail = await checkAvailability({
        roomTypeId: roomType._id,
        propertyId: property._id,
        checkIn,
        checkOut,
        requestedRooms: roomCount,
      });

      if (!avail.isAvailable) {
        return JSON.stringify({
          error: `Insufficient availability for ${roomType.name} between ${checkIn} and ${checkOut}. Please select another room or alternative dates.`,
        });
      }

      // Calculate pricing & validate promo code strictly BEFORE locking rooms
      const pricing = await calculateStayPricing({
        roomTypeId: roomType._id,
        hotelAccountId: property.hotelAccountId,
        checkIn,
        checkOut,
        rooms: roomCount,
        promoCode,
      });

      if (promoCode && promoCode.trim()) {
        const requestedCode = promoCode.trim().toUpperCase();
        if (!pricing.promoCode || pricing.promoCode !== requestedCode || (pricing.discount || 0) <= 0) {
          return JSON.stringify({
            error: `Promo code "${requestedCode}" is invalid, expired, or does not meet minimum stay requirements. Please confirm if you would like to book without it.`,
          });
        }
      }

      // Atomically reserve rooms
      await reserveRooms({
        roomTypeId: roomType._id,
        propertyId: property._id,
        hotelAccountId: property.hotelAccountId,
        checkIn,
        checkOut,
        rooms: roomCount,
      });

      // Create Booking
      const bookingReference = await generateBookingReference(hotel.slug || property.slug || 'stay');

      // Link directly to authenticated user account first, or fallback to registered email match
      const authCtx = getBookingAuthContext();
      let guestUserId: Types.ObjectId | undefined =
        authCtx?.id && Types.ObjectId.isValid(authCtx.id)
          ? new Types.ObjectId(authCtx.id)
          : undefined;
      const cleanGuestEmail = guest.email.toLowerCase().trim();
      if (!guestUserId) {
        const existingUser = await User.findOne({
          $or: [
            { email: cleanGuestEmail },
            { email: { $regex: new RegExp(`^${cleanGuestEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
          ],
        });
        if (existingUser) {
          guestUserId = existingUser._id;
        }
      }

      const booking = await Booking.create({
        bookingReference,
        idempotencyKey: idKey,
        propertyId: property._id,
        hotelAccountId: property.hotelAccountId,
        roomTypeId: roomType._id,
        guest: {
          fullName: guest.fullName.trim(),
          email: cleanGuestEmail,
          phone: guest.phone.trim(),
          nationality: guest.nationality || 'Unspecified',
          guestUserId,
        },
        checkIn: dIn,
        checkOut: dOut,
        nights,
        rooms: roomCount,
        adults: adultCount,
        children: childCount,
        pricing,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        paymentMethod: 'CARD_ON_ARRIVAL',
        source: 'AGENT',
        specialRequests: specialRequests || '',
        hasReview: false,
      });

      if (pricing.promoCode) {
        await PromoCode.findOneAndUpdate(
          { hotelAccountId: property.hotelAccountId, code: pricing.promoCode },
          { $inc: { currentUses: 1 } }
        );
      }

      // Fire-and-forget confirmation email & audit log
      Policy.findOne({ propertyId: property._id })
        .lean()
        .then((policy) =>
          sendBookingConfirmationEmail({
            to: booking.guest.email,
            guestName: booking.guest.fullName,
            bookingReference: booking.bookingReference,
            propertyName: property.name,
            roomTypeName: roomType.name,
            checkIn: booking.checkIn,
            checkOut: booking.checkOut,
            nights: booking.nights,
            rooms: booking.rooms,
            totalAmount: booking.pricing.totalAmount,
            currency: booking.pricing.currency,
            cancellationPolicy: policy?.cancellationPolicy,
            propertyAddress:
              property.address?.formattedAddress ||
              `${property.address?.city || ''}, ${property.address?.country || ''}`,
            propertyPhone: property.contactPhone,
            specialRequests: booking.specialRequests,
          })
        )
        .catch((e) => console.error('[AI Booking Email Error]', e));

      logActivity({
        tenantId: property.hotelAccountId,
        actorId: guestUserId || booking._id,
        actorRole: 'HOTEL_ADMIN',
        action: 'BOOKING_CREATED',
        targetType: 'Booking',
        targetId: booking._id,
        metadata: {
          reference: booking.bookingReference,
          property: property.name,
          source: 'AGENT',
          channel: authCtx?.channel || 'TEXT',
          totalAmount: booking.pricing.totalAmount,
        },
      });

      return JSON.stringify({
        success: true,
        bookingId: booking._id.toString(),
        bookingReference: booking.bookingReference,
        status: booking.status,
        propertyId: property._id.toString(),
        propertyName: property.name,
        roomTypeId: roomType._id.toString(),
        roomTypeName: roomType.name,
        checkIn: dIn.toISOString().split('T')[0],
        checkOut: dOut.toISOString().split('T')[0],
        nights,
        rooms: roomCount,
        adults: adultCount,
        children: childCount,
        guestName: booking.guest.fullName,
        guestEmail: booking.guest.email,
        guestPhone: booking.guest.phone,
        specialRequests: booking.specialRequests || '',
        subtotal: pricing.roomTotal,
        discount: pricing.discount || 0,
        taxAmount: pricing.taxes || 0,
        totalAmount: pricing.totalAmount,
        currency: pricing.currency,
        voucherUrl: `/guest/bookings/${booking._id}/voucher`,
        message: `Reservation request received and pending confirmation! Reference code is ${booking.bookingReference}. Your reservation has been recorded with status PENDING and is awaiting hotel administration approval. You can track it under 'My Reservations'.`,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error executing reservation.' });
    }
  },
  {
    name: 'execute_reservation',
    description:
      'Creates a PENDING hotel reservation request awaiting hotel approval, reserves inventory, generates a unique booking reference, and links it to the guest account in My Reservations.',
    schema: z.object({
      propertyIdOrName: z.string().describe('Property name (e.g. "Milli Dorms"), slug, or ID'),
      roomTypeId: z.string().describe('Selected room type name or ObjectId'),
      checkIn: z.string().describe('Check-in date YYYY-MM-DD'),
      checkOut: z.string().describe('Check-out date YYYY-MM-DD'),
      adults: z.number().optional().default(1).describe('Number of adult guests'),
      children: z.number().optional().default(0).describe('Number of child guests'),
      rooms: z.number().optional().default(1).describe('Number of rooms to book'),
      guest: z.object({
        fullName: z.string().min(2).describe('Full legal name of the primary guest'),
        email: z.string().email().describe('Valid email address for reservation confirmation'),
        phone: z.string().min(5).describe('Contact telephone number including country code'),
        nationality: z.string().optional().describe('Guest nationality'),
      }),
      promoCode: z.string().optional().describe('Optional promo code discount'),
      specialRequests: z.string().optional().describe('Optional guest requests (e.g. quiet room, late check-in)'),
      idempotencyKey: z.string().optional().describe('Unique client submission UUID to prevent accidental double-booking'),
    }),
  }
);

/**
 * Tool 6: Lookup Reservation Status
 */
export const lookupReservationTool = tool(
  async ({ bookingReference, guestEmail }) => {
    try {
      const cleanRef = bookingReference.toUpperCase().trim();
      const cleanEmail = guestEmail.toLowerCase().trim();
      const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      const booking = await Booking.findOne({
        bookingReference: cleanRef,
        $or: [
          { 'guest.email': cleanEmail },
          { 'guest.email': { $regex: new RegExp(`^${escapedEmail}$`, 'i') } },
        ],
      })
        .populate('propertyId', 'name slug address coverImage')
        .populate('roomTypeId', 'name code category')
        .lean();

      if (!booking) {
        return JSON.stringify({
          error: `No reservation found matching reference "${cleanRef}" and email "${cleanEmail}".`,
        });
      }

      const property: any = booking.propertyId;
      const roomType: any = booking.roomTypeId;

      return JSON.stringify({
        success: true,
        bookingReference: booking.bookingReference,
        status: booking.status,
        paymentStatus: booking.paymentStatus,
        propertyName: property ? property.name : 'Unknown Property',
        roomTypeName: roomType ? roomType.name : 'Standard Room',
        checkIn: new Date(booking.checkIn).toISOString().split('T')[0],
        checkOut: new Date(booking.checkOut).toISOString().split('T')[0],
        nights: booking.nights,
        guestName: booking.guest.fullName,
        totalAmount: booking.pricing.totalAmount,
        currency: booking.pricing.currency,
        voucherUrl: `/guest/bookings/${booking._id}/voucher`,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error looking up reservation.' });
    }
  },
  {
    name: 'lookup_reservation',
    description:
      'Look up an existing hotel reservation by its booking reference number and guest email address to verify status, stay dates, and access the digital voucher.',
    schema: z.object({
      bookingReference: z.string().describe('Unique booking reference code (e.g. REF-28941)'),
      guestEmail: z.string().email().describe('Guest email address matching the reservation for identity verification'),
    }),
  }
);

/**
 * Tool 7: Cancel Reservation
 */
export const cancelReservationTool = tool(
  async ({ bookingReference, guestEmail, reason }) => {
    try {
      const cleanRef = bookingReference.toUpperCase().trim();
      const cleanEmail = guestEmail.toLowerCase().trim();
      const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      const booking = await Booking.findOne({
        bookingReference: cleanRef,
        $or: [
          { 'guest.email': cleanEmail },
          { 'guest.email': { $regex: new RegExp(`^${escapedEmail}$`, 'i') } },
        ],
      });

      if (!booking) {
        return JSON.stringify({
          error: `No reservation found matching reference "${cleanRef}" and email "${cleanEmail}".`,
        });
      }

      // Enforce ownership for logged-in guests so one guest cannot cancel another guest's booking
      const authCtx = getBookingAuthContext();
      if (authCtx?.role === 'GUEST') {
        const matchesUserId =
          Boolean(authCtx.id) && booking.guest.guestUserId?.toString() === authCtx.id;
        const matchesAuthEmail =
          Boolean(authCtx.email) &&
          booking.guest.email.toLowerCase().trim() === authCtx.email!.toLowerCase().trim();
        if (!matchesUserId && !matchesAuthEmail) {
          return JSON.stringify({
            error: 'You are only authorized to cancel reservations belonging to your signed-in account.',
          });
        }
      }

      if (booking.status === 'CANCELLED') {
        return JSON.stringify({
          message: `Reservation ${cleanRef} is already cancelled.`,
          status: 'CANCELLED',
        });
      }

      if (['CHECKED_IN', 'CHECKED_OUT', 'COMPLETED'].includes(booking.status)) {
        return JSON.stringify({
          error: `Cannot cancel booking with current status "${booking.status}". Please contact the front desk directly.`,
        });
      }

      // Release rooms in availability inventory
      await releaseRooms({
        roomTypeId: booking.roomTypeId,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        rooms: booking.rooms || 1,
      });

      // Restore promo code usage if applied
      if (booking.pricing?.promoCode) {
        await PromoCode.findOneAndUpdate(
          {
            hotelAccountId: booking.hotelAccountId,
            code: booking.pricing.promoCode,
            currentUses: { $gt: 0 },
          },
          { $inc: { currentUses: -1 } }
        );
      }

      // Update booking status
      booking.status = 'CANCELLED';
      booking.cancellation = {
        cancelledAt: new Date(),
        cancelledBy: 'GUEST',
        reason: reason || 'Cancelled via AI Concierge Booking Assistant',
        refundAmount: 0,
      };
      await booking.save();

      return JSON.stringify({
        success: true,
        bookingReference: booking.bookingReference,
        status: 'CANCELLED',
        cancelledAt: booking.cancellation.cancelledAt,
        message: `Reservation ${booking.bookingReference} has been successfully cancelled and inventory released.`,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Error cancelling reservation.' });
    }
  },
  {
    name: 'cancel_reservation',
    description:
      'Safely cancels an active reservation by reference and guest email, releasing the room inventory back into the hotel pool.',
    schema: z.object({
      bookingReference: z.string().describe('Unique booking reference code (e.g. REF-28941)'),
      guestEmail: z.string().email().describe('Guest email address to authorize the cancellation'),
      reason: z.string().optional().describe('Optional cancellation reason provided by the guest'),
    }),
  }
);

/**
 * 8. Prepare Editable Booking Details Popup (Voice & Interactive Checkout)
 * Deterministically validates room availability & exact pricing, pre-fills guest profile details,
 * and signals the UI to open an editable Guest Details confirmation modal (Name, Email, Phone)
 * so guests never have to spell emails/phone numbers aloud over speech-to-text.
 */
export const prepareBookingDetailsTool = tool(
  async ({
    propertyIdOrName,
    roomTypeId,
    checkIn,
    checkOut,
    adults,
    children,
    rooms,
    promoCode,
    specialRequests,
    guest,
  }) => {
    try {
      const property = await resolveProperty(propertyIdOrName);
      if (!property) {
        return JSON.stringify({ error: `Property not found for identifier "${propertyIdOrName}".` });
      }
      if (property.status !== 'PUBLISHED') {
        return JSON.stringify({ error: `"${property.name}" is currently not accepting bookings.` });
      }

      const hotel = await HotelAccount.findById(property.hotelAccountId).lean();
      if (!hotel || hotel.status !== 'ACTIVE') {
        return JSON.stringify({ error: `"${property.name}" is currently not accepting bookings.` });
      }

      const dIn = normalizeDate(checkIn);
      const dOut = normalizeDate(checkOut);
      const today = normalizeDate(new Date());
      if (isNaN(dIn.getTime()) || isNaN(dOut.getTime())) {
        return JSON.stringify({ error: 'Invalid check-in or check-out date format. Please use YYYY-MM-DD.' });
      }
      if (dIn < today) {
        return JSON.stringify({
          error: `Check-in date (${dIn.toISOString().split('T')[0]}) cannot be in the past. Please confirm upcoming dates.`,
        });
      }
      if (dOut <= dIn) {
        return JSON.stringify({ error: 'Check-out date must be strictly after check-in date.' });
      }
      const nights = Math.round((dOut.getTime() - dIn.getTime()) / (1000 * 60 * 60 * 24));

      let roomType = null;
      if (roomTypeId && Types.ObjectId.isValid(roomTypeId)) {
        roomType = await RoomType.findOne({ _id: roomTypeId, propertyId: property._id, isActive: true }).lean();
      }
      if (!roomType && roomTypeId) {
        roomType = await RoomType.findOne({
          propertyId: property._id,
          isActive: true,
          name: new RegExp(roomTypeId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        }).lean();
      }
      if (!roomType) {
        roomType = await RoomType.findOne({ propertyId: property._id, isActive: true })
          .sort({ basePricePerNight: 1 })
          .lean();
      }
      if (!roomType) {
        return JSON.stringify({ error: `No active room type found matching "${roomTypeId}" for ${property.name}.` });
      }

      const roomCount = Math.max(1, rooms || 1);
      const adultCount = Math.max(1, adults || 1);
      const childCount = Math.max(0, children || 0);
      const maxAdults = (roomType.maxOccupancy?.adults || 2) * roomCount;
      const maxChildren = (roomType.maxOccupancy?.children || 0) * roomCount;
      const totalCapacity = maxAdults + maxChildren;
      if (adultCount > maxAdults || adultCount + childCount > totalCapacity) {
        return JSON.stringify({
          error: `Requested guests (${adultCount} adults, ${childCount} children) exceed maximum capacity of ${totalCapacity} guests (${maxAdults} adults max) for ${roomCount} "${roomType.name}" room(s).`,
        });
      }

      const avail = await checkAvailability({
        roomTypeId: roomType._id,
        propertyId: property._id,
        checkIn,
        checkOut,
        requestedRooms: roomCount,
      });
      if (!avail.isAvailable) {
        return JSON.stringify({
          error: `Insufficient availability for ${roomType.name} between ${checkIn} and ${checkOut}. Please select another room or dates.`,
        });
      }

      const pricing = await calculateStayPricing({
        roomTypeId: roomType._id,
        hotelAccountId: property.hotelAccountId,
        checkIn,
        checkOut,
        rooms: roomCount,
        promoCode,
      });

      // Pre-fill guest details from authenticated account when not explicitly provided
      const authCtx = getBookingAuthContext();
      let dbUser: any = null;
      if (authCtx?.id && Types.ObjectId.isValid(authCtx.id)) {
        dbUser = await User.findById(authCtx.id).select('fullName email phone').lean();
      }

      const bookingDraft = {
        propertyId: property._id.toString(),
        propertyName: property.name,
        propertyCity: property.address?.city || '',
        roomTypeId: roomType._id.toString(),
        roomTypeName: roomType.name,
        checkIn: dIn.toISOString().split('T')[0],
        checkOut: dOut.toISOString().split('T')[0],
        nights,
        rooms: roomCount,
        adults: adultCount,
        children: childCount,
        promoCode: pricing.promoCode || promoCode || '',
        specialRequests: specialRequests || '',
        pricing: {
          subtotal: pricing.roomTotal,
          discount: pricing.discount || 0,
          taxAmount: pricing.taxes || 0,
          totalAmount: pricing.totalAmount,
          currency: pricing.currency,
        },
        guest: {
          fullName: (guest?.fullName || dbUser?.fullName || authCtx?.fullName || '').trim(),
          email: (guest?.email || dbUser?.email || authCtx?.email || '').trim(),
          phone: (guest?.phone || dbUser?.phone || '').trim(),
        },
      };

      return JSON.stringify({
        success: true,
        uiAction: 'OPEN_BOOKING_DETAILS',
        bookingDraft,
        message: `Opened the editable Booking Details popup on the guest's screen for ${roomType.name} at ${property.name} (${bookingDraft.checkIn} to ${bookingDraft.checkOut}, total ${pricing.currency} ${pricing.totalAmount.toLocaleString()}). Briefly tell the guest to review or edit their name, email, and phone number in the popup and tap Confirm to submit their reservation.`,
      });
    } catch (err: any) {
      return JSON.stringify({ error: err.message || 'Failed to prepare booking details popup.' });
    }
  },
  {
    name: 'prepare_booking_details',
    description:
      'Opens an interactive editable Booking Details popup on the user screen (pre-filled with verified stay dates, exact live total price, and editable Name, Email, and Phone fields) once the guest chooses a hotel, room, and dates to book. Always prefer calling this during voice calls instead of asking the guest to spell out email and phone aloud.',
    schema: z.object({
      propertyIdOrName: z.string().describe('Property name, slug, or ID'),
      roomTypeId: z.string().describe('Selected RoomType ID or exact room name'),
      checkIn: z.string().describe('Check-in date in YYYY-MM-DD'),
      checkOut: z.string().describe('Check-out date in YYYY-MM-DD'),
      adults: z.number().int().min(1).default(1),
      children: z.number().int().min(0).default(0),
      rooms: z.number().int().min(1).default(1),
      promoCode: z.string().optional(),
      specialRequests: z.string().optional(),
      guest: z
        .object({
          fullName: z.string().optional(),
          email: z.string().optional(),
          phone: z.string().optional(),
        })
        .optional()
        .describe('Any guest contact details already spoken (missing fields are auto-filled from their profile)'),
    }),
  }
);

/**
 * Exported Array of All Approved Booking Tools
 */
export const bookingTools = [
  discoverMarketplacePropertiesTool,
  askPropertyPoliciesRAGTool,
  checkRoomAvailabilityTool,
  calculateStayQuoteTool,
  prepareBookingDetailsTool,
  executeReservationTool,
  lookupReservationTool,
  cancelReservationTool,
];
