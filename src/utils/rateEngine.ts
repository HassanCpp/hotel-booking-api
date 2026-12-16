import { Types } from 'mongoose';
import { RoomType } from '../models/RoomType';
import { Availability } from '../models/Availability';
import { RatePlan } from '../models/RatePlan';
import { PromoCode } from '../models/PromoCode';
import { HotelAccount } from '../models/HotelAccount';
import { IBookingPricing } from '../models/Booking';

export interface ResolveRateResult {
  effectiveRate: number;
  source: 'DATE_OVERRIDE' | 'RATE_PLAN' | 'BASE_RATE';
  ratePlanName?: string;
}

/**
 * Normalizes Date to midnight UTC for uniform calendar calculations
 */
export function normalizeDate(date: Date | string): Date {
  if (typeof date === 'string') {
    const clean = date.split('T')[0];
    const parts = clean.split('-');
    if (parts.length === 3) {
      const [y, m, d] = parts.map(Number);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
        return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
      }
    }
  }
  const d = new Date(date);
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0));
}

/**
 * Pure helper computing effective rate for a single night from pre-fetched Availability and RatePlans.
 */
function resolveNightRateFromPrefetched(params: {
  date: Date;
  nightsCount: number;
  bookingLeadDays: number;
  basePrice: number;
  avail?: { rateOverride?: number } | null;
  activePlans: Array<{
    name: string;
    validFrom: Date;
    validTo: Date;
    daysOfWeek?: number[];
    minNights?: number;
    maxNights?: number;
    advanceBookingDays?: number;
    adjustmentType: string;
    adjustmentValue: number;
  }>;
}): ResolveRateResult {
  const normalizedDate = normalizeDate(params.date);

  if (params.avail && typeof params.avail.rateOverride === 'number' && params.avail.rateOverride > 0) {
    return {
      effectiveRate: params.avail.rateOverride,
      source: 'DATE_OVERRIDE',
    };
  }

  const dayOfWeek = normalizedDate.getUTCDay();
  const dateMs = normalizedDate.getTime();

  for (const plan of params.activePlans) {
    if (normalizeDate(plan.validFrom).getTime() > dateMs || normalizeDate(plan.validTo).getTime() < dateMs) {
      continue;
    }
    if (plan.daysOfWeek && plan.daysOfWeek.length > 0 && !plan.daysOfWeek.includes(dayOfWeek)) {
      continue;
    }
    if (plan.minNights && params.nightsCount < plan.minNights) {
      continue;
    }
    if (plan.maxNights && params.nightsCount > plan.maxNights) {
      continue;
    }
    if (plan.advanceBookingDays && params.bookingLeadDays < plan.advanceBookingDays) {
      continue;
    }

    let calculatedRate = params.basePrice;
    if (plan.adjustmentType === 'FIXED_PRICE') {
      calculatedRate = plan.adjustmentValue;
    } else if (plan.adjustmentType === 'PERCENTAGE_INCREASE') {
      calculatedRate = params.basePrice * (1 + plan.adjustmentValue / 100);
    } else if (plan.adjustmentType === 'PERCENTAGE_DISCOUNT') {
      calculatedRate = Math.max(0, params.basePrice * (1 - plan.adjustmentValue / 100));
    }

    return {
      effectiveRate: Math.round(calculatedRate),
      source: 'RATE_PLAN',
      ratePlanName: plan.name,
    };
  }

  return {
    effectiveRate: params.basePrice,
    source: 'BASE_RATE',
  };
}

/**
 * Resolves the effective rate for a single calendar night.
 * Hierarchy:
 * 1. Availability.rateOverride (per-date override set by admin)
 * 2. Active RatePlan with highest priority
 * 3. RoomType.basePricePerNight
 */
export async function resolveNightRate(params: {
  roomTypeId: Types.ObjectId | string;
  date: Date;
  nightsCount: number;
  bookingLeadDays: number;
  basePrice: number;
}): Promise<ResolveRateResult> {
  const normalizedDate = normalizeDate(params.date);

  const [avail, activePlans] = await Promise.all([
    Availability.findOne({
      roomTypeId: params.roomTypeId,
      date: normalizedDate,
    }).lean(),
    RatePlan.find({
      roomTypeId: params.roomTypeId,
      isActive: true,
      validFrom: { $lte: normalizedDate },
      validTo: { $gte: normalizedDate },
    })
      .sort({ priority: -1 })
      .lean(),
  ]);

  return resolveNightRateFromPrefetched({
    date: normalizedDate,
    nightsCount: params.nightsCount,
    bookingLeadDays: params.bookingLeadDays,
    basePrice: params.basePrice,
    avail,
    activePlans,
  });
}

export interface CalculatePricingParams {
  roomTypeId: Types.ObjectId | string;
  hotelAccountId: Types.ObjectId | string;
  checkIn: Date | string;
  checkOut: Date | string;
  rooms?: number;
  promoCode?: string;
  addOns?: Array<{ name: string; price: number }>;
  taxRate?: number;
  rateOverridePerNight?: number; // Optional admin manual override
}

/**
 * Calculates complete stay pricing across all nights.
 */
export async function calculateStayPricing(
  params: CalculatePricingParams
): Promise<IBookingPricing & { nightsBreakdown: Array<{ date: string; rate: number }> }> {
  const roomType = await RoomType.findById(params.roomTypeId).lean();
  if (!roomType) {
    throw new Error('Room type not found');
  }

  const checkIn = normalizeDate(params.checkIn);
  const checkOut = normalizeDate(params.checkOut);

  const diffTime = checkOut.getTime() - checkIn.getTime();
  const nights = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));
  const rooms = params.rooms || 1;

  const now = new Date();
  const bookingLeadDays = Math.max(
    0,
    Math.round((checkIn.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
  );

  let roomTotal = 0;
  let dominantRatePlan: string | undefined = undefined;
  const nightsBreakdown: Array<{ date: string; rate: number }> = [];

  const dateList: Date[] = [];
  for (let i = 0; i < nights; i++) {
    dateList.push(new Date(checkIn.getTime() + i * 24 * 60 * 60 * 1000));
  }
  const lastNight = dateList[dateList.length - 1];

  const hasManualOverride =
    typeof params.rateOverridePerNight === 'number' && params.rateOverridePerNight >= 0;

  // Batch-fetch per-date Availability overrides, RatePlans, Hotel currency, and optional PromoCode in parallel
  const [avails, activePlans, hotelAccount, promo] = await Promise.all([
    hasManualOverride
      ? Promise.resolve([])
      : Availability.find({
          roomTypeId: roomType._id,
          date: { $in: dateList },
        })
          .select('date rateOverride')
          .lean(),
    hasManualOverride
      ? Promise.resolve([])
      : RatePlan.find({
          roomTypeId: roomType._id,
          isActive: true,
          validFrom: { $lte: lastNight },
          validTo: { $gte: checkIn },
        })
          .sort({ priority: -1 })
          .lean(),
    HotelAccount.findById(params.hotelAccountId).select('currency').lean(),
    params.promoCode && params.promoCode.trim()
      ? PromoCode.findOne({
          hotelAccountId: params.hotelAccountId,
          code: params.promoCode.trim().toUpperCase(),
          isActive: true,
          validFrom: { $lte: checkIn },
          validTo: { $gte: checkOut },
        }).lean()
      : Promise.resolve(null),
  ]);

  const availByDate = new Map<string, { rateOverride?: number }>();
  for (const a of avails) {
    availByDate.set(normalizeDate(a.date).toISOString().split('T')[0], a);
  }

  for (const currentDate of dateList) {
    const dateKey = currentDate.toISOString().split('T')[0];

    let nightlyRate = roomType.basePricePerNight;
    if (hasManualOverride) {
      nightlyRate = params.rateOverridePerNight!;
    } else {
      const rateRes = resolveNightRateFromPrefetched({
        date: currentDate,
        nightsCount: nights,
        bookingLeadDays,
        basePrice: roomType.basePricePerNight,
        avail: availByDate.get(dateKey),
        activePlans,
      });
      nightlyRate = rateRes.effectiveRate;
      if (rateRes.ratePlanName) {
        dominantRatePlan = rateRes.ratePlanName;
      }
    }

    roomTotal += nightlyRate * rooms;
    nightsBreakdown.push({
      date: dateKey,
      rate: nightlyRate,
    });
  }

  const averageRatePerNight = Math.round(roomTotal / (nights * rooms));

  // Add-ons
  const addOns = params.addOns || [];
  const addOnsTotal = addOns.reduce((acc, curr) => acc + (curr.price || 0), 0);

  // Promo Code Validation & Discount Calculation
  let discount = 0;
  let appliedPromoCode: string | undefined = undefined;

  if (promo) {
    const meetsMinNights = !promo.minNights || nights >= promo.minNights;
    const meetsMinBooking = !promo.minBookingAmount || roomTotal >= promo.minBookingAmount;
    const meetsMaxUses = !promo.maxUses || promo.currentUses < promo.maxUses;
    const meetsRoomType =
      !promo.applicableRoomTypes ||
      promo.applicableRoomTypes.length === 0 ||
      promo.applicableRoomTypes.some(
        (rtId) => rtId.toString() === roomType._id.toString()
      );

    if (meetsMinNights && meetsMinBooking && meetsMaxUses && meetsRoomType) {
      if (promo.discountType === 'PERCENTAGE') {
        let calculatedDiscount = (roomTotal * promo.discountValue) / 100;
        if (promo.maxDiscountAmount && calculatedDiscount > promo.maxDiscountAmount) {
          calculatedDiscount = promo.maxDiscountAmount;
        }
        discount = Math.round(calculatedDiscount);
      } else if (promo.discountType === 'FIXED_AMOUNT') {
        discount = Math.min(roomTotal, promo.discountValue);
      }
      appliedPromoCode = promo.code;
    }
  }

  const currency = hotelAccount?.currency || 'PKR';

  // Taxes (Default 16% GST)
  const taxRate = typeof params.taxRate === 'number' ? params.taxRate : 0.16;
  const taxableAmount = Math.max(0, roomTotal - discount + addOnsTotal);
  const taxes = Math.round(taxableAmount * taxRate);

  const totalAmount = taxableAmount + taxes;

  return {
    ratePerNight: averageRatePerNight,
    ratePlanName: dominantRatePlan,
    roomTotal,
    taxes,
    taxRate,
    addOns,
    discount,
    promoCode: appliedPromoCode,
    totalAmount,
    currency,
    nightsBreakdown,
  };
}
