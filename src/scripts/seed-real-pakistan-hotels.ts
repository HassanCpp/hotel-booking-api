import mongoose, { Types } from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';

dotenv.config();

import { User } from '../models/User';
import { HotelAccount } from '../models/HotelAccount';
import { HotelMembership } from '../models/HotelMembership';
import { Property, PropertyType } from '../models/Property';
import { RoomType, RoomCategory, RoomViewType, OutdoorSpaceType, MealPlanType } from '../models/RoomType';
import { Policy } from '../models/Policy';
import { Availability } from '../models/Availability';
import { PromoCode } from '../models/PromoCode';
import { RatePlan } from '../models/RatePlan';
import { FeaturedDestination } from '../models/FeaturedDestination';
import { KnowledgeDocument } from '../models/KnowledgeDocument';
import { DocumentIngestionService } from '../services/ai/document-ingestion.service';
import { normalizeDate } from '../utils/rateEngine';
import { env } from '../config/env';

interface RealRoomSeed {
  name: string;
  code: string;
  category: RoomCategory;
  viewType: RoomViewType;
  outdoorSpace: OutdoorSpaceType;
  description: string;
  maxOccupancy: { adults: number; children: number };
  bedConfig: string;
  primaryBed: string;
  bedCount: number;
  roomSizeSqm: number;
  totalUnits: number;
  basePricePerNight: number;
  mealPlan: MealPlanType;
  amenities: string[];
  hasTub?: boolean;
  hasDoubleVanity?: boolean;
}

interface RealHotelSeed {
  hotelName: string;
  hotelSlug: string;
  adminFullName: string;
  adminEmail: string;
  adminPassword: string;
  contactPhone: string;
  propertyName: string;
  propertySlug: string;
  propertyType: PropertyType;
  starRating: number;
  averageRating: number;
  reviewCount: number;
  isFeaturedOnHome?: boolean;
  featuredPriority?: number;
  checkInTime: string;
  checkOutTime: string;
  description: string;
  address: {
    street: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    coordinates: { lat: number; lng: number };
    formattedAddress: string;
  };
  neighborhood: string;
  nearbyLandmarks: string[];
  diningVenues: string[];
  poolAndWellness: string;
  airportShuttleInfo: string;
  parkingInfo: string;
  laundryInfo: string;
  earlyCheckInLateOut: string;
  coupleAndIdPolicy: string;
  coverImage: string;
  gallery: string[];
  amenities: string[];
  cancellationPolicy: string;
  cancellationDeadlineHours: number;
  petPolicy: { allowed: boolean; fee: number; notes: string };
  smokingPolicy: { allowed: boolean; notes: string };
  childPolicy: string;
  customRules: Array<{ title: string; content: string }>;
  promoCode?: {
    code: string;
    description: string;
    discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
    discountValue: number;
    maxDiscountAmount?: number;
    minNights?: number;
  };
  weekendPremiumPct?: number;
  rooms: RealRoomSeed[];
}

// Verified high-resolution Unsplash hotel & room photography pools
const PHOTO = {
  luxLobby: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
  luxExterior: 'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1200&q=80',
  luxPool: 'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1200&q=80',
  boutiqueFacade: 'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?auto=format&fit=crop&w=1200&q=80',
  modernTower: 'https://images.unsplash.com/photo-1551882547-ff40c63fe5fa?auto=format&fit=crop&w=1200&q=80',
  heritageArch: 'https://images.unsplash.com/photo-1564501049412-61c2a3083791?auto=format&fit=crop&w=1200&q=80',
  apartmentLiving: 'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1200&q=80',
  rooftopPool: 'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1200&q=80',
  mountainResort: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=1200&q=80',
  pineLodge: 'https://images.unsplash.com/photo-1445019980597-93fa8acb246c?auto=format&fit=crop&w=1200&q=80',
  kingRoom1: 'https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=1200&q=80',
  kingRoom2: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
  twinRoom: 'https://images.unsplash.com/photo-1595576508898-0ad5c879a061?auto=format&fit=crop&w=1200&q=80',
  suite1: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1200&q=80',
  suite2: 'https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1200&q=80',
  penthouse: 'https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1200&q=80',
  dining: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80',
  spa: 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?auto=format&fit=crop&w=1200&q=80',
  businessRoom: 'https://images.unsplash.com/photo-1618773928121-c32242e63f39?auto=format&fit=crop&w=1200&q=80',
  cozyBudget: 'https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1200&q=80',
};

const REAL_HOTELS: RealHotelSeed[] = [
  // =========================================================================
  // LAHORE FLOOD — 14 REAL HOTELS COVERING EVERY MAJOR DISTRICT & PRICE TIER
  // =========================================================================
  {
    hotelName: 'Pearl-Continental Hotels Pakistan (Lahore)',
    hotelSlug: 'pc-lahore-group',
    adminFullName: 'Tariq Mahmood Hashwani',
    adminEmail: 'admin@pclahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 505 505',
    propertyName: 'Pearl-Continental Hotel Lahore',
    propertySlug: 'pearl-continental-lahore',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.86,
    reviewCount: 318,
    isFeaturedOnHome: true,
    featuredPriority: 1,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Lahore’s iconic flagship 5-star luxury hotel on Shahrah-e-Quaid-e-Azam (The Mall). Features six signature restaurants including Bukhara and Tai-Pan, an outdoor swimming pool, full-service health club and spa, executive lounges, and grand conference ballrooms.',
    address: {
      street: 'Shahrah-e-Quaid-e-Azam (The Mall), Garhi Shahu',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54000',
      coordinates: { lat: 31.5529, lng: 74.3375 },
      formattedAddress: 'Shahrah-e-Quaid-e-Azam (The Mall), Garhi Shahu, Lahore 54000, Pakistan',
    },
    neighborhood: 'Mall Road / Garhi Shahu',
    nearbyLandmarks: ['Alhamra Arts Council (5 min)', 'Lahore Zoo (6 min)', 'Governor House (4 min)', 'Allama Iqbal International Airport (25 min)'],
    diningVenues: [
      'Bukhara (Traditional Pakistani BBQ & Karahi — 19:00 to 23:30)',
      'Marco Polo (International Buffet Breakfast 06:30–10:30, Lunch & Dinner)',
      'Tai-Pan (Fine Chinese Cuisine — 12:30 to 23:00)',
      'Dumpukht (Royal Mughlai Dining — 19:00 to 23:30)',
      'Sakura (Authentic Japanese & Sushi — 12:30 to 23:00)',
      'Cakery & Chandni Lounge (24-Hour Coffee & Pastries)',
    ],
    poolAndWellness: 'Outdoor swimming pool (07:00–21:00; ladies-only swim hours 10:00–13:00 Mon–Fri), 24-hour gymnasium, sauna, steam room, Jacuzzi, and full-service massage spa.',
    airportShuttleInfo: '24/7 private luxury sedan airport transfer from Allama Iqbal International Airport for PKR 6,500 one-way (complimentary for Executive Club & Suite guests).',
    parkingInfo: 'Complimentary 24-hour valet parking and secured multi-tier guest parking with explosives screening at entry.',
    laundryInfo: 'Same-day express laundry & dry cleaning (submitted before 10:00 AM returned by 18:00). Pressing from PKR 450/item; dry cleaning from PKR 1,200/suit.',
    earlyCheckInLateOut: 'Early check-in before 11:00 AM is subject to availability at 50% night charge. Late check-out until 15:00 complimentary for Executive Club guests; 15:00–18:00 charged 50%, after 18:00 full night.',
    coupleAndIdPolicy: 'Original valid CNIC (Pakistani nationals) or Passport with valid visa (foreign nationals) is mandatory for all adult guests. Married couples must present CNICs showing spouse name or valid Nikah Nama.',
    coverImage: PHOTO.luxExterior,
    gallery: [PHOTO.luxExterior, PHOTO.luxLobby, PHOTO.luxPool, PHOTO.suite1, PHOTO.dining],
    amenities: ['Outdoor Swimming Pool', 'Full-Service Spa & Sauna', '6 Fine-Dining Restaurants', '24/7 Fitness Center', 'Executive Club Lounge', 'Valet Parking', 'Airport Limousine Transfer', 'High-Speed Wi-Fi', '24/7 Room Service', 'Grand Conference Ballrooms'],
    cancellationPolicy: 'Free cancellation up to 48 hours before check-in. Cancellations within 48 hours or no-shows incur a 1-night room + tax charge.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not permitted anywhere on property. Certified service animals require 48-hour advance written approval.' },
    smokingPolicy: { allowed: false, notes: 'All guestrooms and indoor restaurants are strictly non-smoking. Designated outdoor poolside & courtyard smoking areas available. PKR 25,000 deep-cleaning fee for violations.' },
    childPolicy: 'Children up to 6 years stay free using existing bedding and enjoy complimentary breakfast. Children 7–12 receive 50% off buffet dining. Extra rollaway bed available for PKR 6,000/night.',
    customRules: [
      { title: 'Security & Identification', content: 'Original CNIC or Passport required for every adult guest at check-in. Unregistered visitors are not allowed in guestroom floors after 22:00.' },
      { title: 'Pool Attire & Ladies Hours', content: 'Proper swimwear required. Ladies-only swimming hours operate Monday through Friday from 10:00 AM to 1:00 PM.' },
    ],
    promoCode: { code: 'LAHORE15', description: '15% off Lahore Direct Booking', discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: 18000, minNights: 2 },
    weekendPremiumPct: 12,
    rooms: [
      { name: 'Standard King Room', code: 'PCL-STD-K', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '34m² classic luxury room featuring plush king bedding, ergonomic work desk, marble bath, and complimentary buffet breakfast at Marco Polo.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 34, totalUnits: 18, basePricePerNight: 38000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High-Speed Wi-Fi', '55" Smart TV', 'Minibar', 'In-Room Safe', 'Coffee & Tea Maker', '24/7 Room Service'], hasTub: true },
      { name: 'Deluxe Twin Room', code: 'PCL-DLX-T', category: 'DELUXE', viewType: 'POOL_VIEW', outdoorSpace: 'NONE', description: '38m² sunlit poolside deluxe room with two plush twin beds, seating nook, rainfall shower & soaking tub.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '2 Twin Beds', primaryBed: 'Twin', bedCount: 2, roomSizeSqm: 38, totalUnits: 14, basePricePerNight: 42000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Pool View', 'High-Speed Wi-Fi', 'Marble Bathtub', 'Minibar', 'Work Desk', 'Iron & Board'], hasTub: true },
      { name: 'Executive Club King', code: 'PCL-EXC-K', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '44m² upper-floor executive room with exclusive Executive Club Lounge access, evening high-tea, complimentary airport pickup, and late 3 PM check-out.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 10, basePricePerNight: 56000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Executive Lounge Access', 'Free Airport Transfer', 'Espresso Machine', 'Express Pressing (2 pcs)', 'High-Speed Wi-Fi'], hasTub: true, hasDoubleVanity: true },
      { name: 'Business Suite', code: 'PCL-BUS-S', category: 'SUITE', viewType: 'POOL_VIEW', outdoorSpace: 'BALCONY', description: '68m² one-bedroom suite with separate living parlor, guest powder room, dining table for 4, and panoramic Mall Road views.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 68, totalUnits: 6, basePricePerNight: 85000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Separate Living Room', 'Executive Lounge Access', 'Free Airport Transfer', 'Guest Powder Room', 'Butler Service'], hasTub: true, hasDoubleVanity: true },
      { name: 'Royal Presidential Suite', code: 'PCL-PRS-S', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '150m² flagship presidential residence featuring formal dining hall, private study, Jacuzzi marble bath, and dedicated 24-hour butler.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 150, totalUnits: 2, basePricePerNight: 185000, mealPlan: 'HALF_BOARD', amenities: ['24h Dedicated Butler', 'Private Jacuzzi', 'Formal Dining Hall', 'Airport Chauffeur', 'Executive Lounge Access'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Nishat Hospitality Group (Johar Town)',
    hotelSlug: 'nishat-johar-town-group',
    adminFullName: 'Ahsan Mansha',
    adminEmail: 'admin@nishatjohartown.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 646 835',
    propertyName: 'The Nishat Hotel Johar Town (Emporium Mall)',
    propertySlug: 'nishat-hotel-johar-town',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.91,
    reviewCount: 274,
    isFeaturedOnHome: true,
    featuredPriority: 2,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Ultra-modern 5-star luxury hotel directly connected to Emporium Mall and 3 minutes from Lahore Expo Centre. Celebrated for its temperature-controlled indoor infinity pool, Misoso Japanese dining, contemporary designer rooms, and seamless shopping access.',
    address: {
      street: 'Abdul Haque Road, Adjacent Emporium Mall, Johar Town',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54782',
      coordinates: { lat: 31.4673, lng: 74.2661 },
      formattedAddress: 'Abdul Haque Road, Emporium Mall, Johar Town, Lahore 54782, Pakistan',
    },
    neighborhood: 'Johar Town / Emporium Mall',
    nearbyLandmarks: ['Emporium Mall (Direct Indoor Access)', 'Lahore International Expo Centre (3 min)', 'Shaukat Khanum Hospital (6 min)', 'UCP & UMT Campuses (5 min)'],
    diningVenues: [
      'The Bistro (All-Day International Buffet — Breakfast 06:30–10:30, Hi-Tea 16:00–19:00, Dinner 19:30–23:30)',
      'Misoso (Pan-Asian & Live Teppanyaki Japanese — 13:00–23:30)',
      'The Cafe (Artisan Espresso, Gelato & Pastries — 08:00–00:00)',
    ],
    poolAndWellness: 'Heated indoor infinity swimming pool (07:00–22:00; dedicated ladies-only hours 11:00–14:00 daily), modern TechnoGym fitness club, sauna, and steam room.',
    airportShuttleInfo: 'Private airport pickup/drop-off available for PKR 5,500 one-way (35 minutes via Ring Road). Complimentary for Royal Suite bookings.',
    parkingInfo: 'Direct complimentary covered basement parking with dedicated hotel elevators into Emporium Mall.',
    laundryInfo: 'Express 4-hour laundry & dry-cleaning service available daily; standard shirt pressing PKR 400.',
    earlyCheckInLateOut: 'Check-in from 14:00; early arrival before 10:00 incurs half-day fee subject to room availability. Late check-out up to 14:00 complimentary upon request.',
    coupleAndIdPolicy: 'Original CNIC or valid Passport required for all adults at check-in. Local couples must provide matching spouse CNICs or Nikah Nama.',
    coverImage: PHOTO.rooftopPool,
    gallery: [PHOTO.rooftopPool, PHOTO.modernTower, PHOTO.kingRoom1, PHOTO.suite2, PHOTO.dining],
    amenities: ['Direct Emporium Mall Access', 'Heated Indoor Infinity Pool', 'Misoso Japanese Restaurant', 'TechnoGym Fitness Center', 'Sauna & Steam Room', 'Free Basement Parking', 'Expo Centre Shuttle', 'High-Speed Fiber Wi-Fi', '24/7 Concierge'],
    cancellationPolicy: 'Free cancellation up to 24 hours prior to check-in. Late cancellations incur 1-night room charge.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed due to mall-integrated hygiene protocols. Service animals allowed with prior notice.' },
    smokingPolicy: { allowed: false, notes: 'Strictly non-smoking rooms. Outdoor terrace lounge available on the 4th floor.' },
    childPolicy: 'Children under 8 stay free with parents in existing beds. Baby cots provided free of charge upon request.',
    customRules: [
      { title: 'Emporium Mall Access', content: 'Hotel keycard grants private elevator access directly to Emporium Mall Level 2 from 10:00 AM to 11:00 PM.' },
      { title: 'Expo Delegate Priority', content: 'Complimentary morning shuttle to Lahore Expo Centre runs every 30 minutes during trade exhibitions.' },
    ],
    promoCode: { code: 'WELCOME10', description: '10% Welcome Discount at Nishat Johar Town', discountType: 'PERCENTAGE', discountValue: 10, maxDiscountAmount: 12000, minNights: 1 },
    weekendPremiumPct: 10,
    rooms: [
      { name: 'Deluxe King Room', code: 'NJT-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '36m² sleek contemporary king room with floor-to-ceiling soundproof glazing, luxury rain shower, and gourmet breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 36, totalUnits: 20, basePricePerNight: 36500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Soundproof Windows', '55" 4K Smart TV', 'High-Speed Wi-Fi', 'Rain Shower', 'Minibar', 'Digital Safe'] },
      { name: 'Executive Emporium View', code: 'NJT-EXC-V', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '45m² executive room with lounge seating, Nespresso bar, complimentary garment pressing, and late check-out privilege.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 45, totalUnits: 12, basePricePerNight: 46000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Nespresso Machine', 'Late Check-Out 14:00', 'Bathtub & Rain Shower', 'Workstation', 'High-Speed Wi-Fi'], hasTub: true },
      { name: 'Junior Suite', code: 'NJT-JNR-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '62m² designer junior suite featuring open-plan lounge, dining area, marble soaking tub, and complimentary Hi-Tea for two.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Lounge Sofa', primaryBed: 'King', bedCount: 1, roomSizeSqm: 62, totalUnits: 8, basePricePerNight: 68000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Private Balcony', 'Complimentary Hi-Tea', 'Soaking Tub', 'Lounge Area', 'Nespresso Bar'], hasTub: true, hasDoubleVanity: true },
      { name: 'Royal Emporium Suite', code: 'NJT-RYL-S', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '125m² penthouse suite with master bedroom, second guest room, formal dining lounge, pantry, and VIP airport limousine.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 125, totalUnits: 3, basePricePerNight: 125000, mealPlan: 'HALF_BOARD', amenities: ['2 Bedrooms', 'VIP Airport Limousine', 'Private Pantry', 'Jacuzzi Tub', '24h Butler'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Nishat Boutique Hospitality (Gulberg)',
    hotelSlug: 'nishat-gulberg-group',
    adminFullName: 'Sanaullah Tariq',
    adminEmail: 'admin@nishatgulberg.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 000 777',
    propertyName: 'The Nishat Hotel Gulberg',
    propertySlug: 'nishat-hotel-gulberg',
    propertyType: 'BOUTIQUE',
    starRating: 5,
    averageRating: 4.89,
    reviewCount: 215,
    isFeaturedOnHome: true,
    featuredPriority: 3,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Premier luxury boutique hotel tucked steps off Lahore’s culinary capital M.M. Alam Road in Gulberg III. Celebrated for designer suites, multi-bedroom serviced residences, heated indoor pool, and boutique personalized concierge.',
    address: {
      street: '9-A Mian Mehmood Ali Kasoori Road, Off M.M. Alam Road, Gulberg III',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54660',
      coordinates: { lat: 31.5122, lng: 74.3512 },
      formattedAddress: '9-A Mian Mehmood Ali Kasoori Road, Gulberg III, Lahore 54660, Pakistan',
    },
    neighborhood: 'Gulberg III / M.M. Alam Road',
    nearbyLandmarks: ['M.M. Alam Road Restaurants (2 min walk)', 'Liberty Market (4 min)', 'Gaddafi Stadium (6 min)', 'Packages Mall (14 min)'],
    diningVenues: [
      'The Cube (Contemporary Fine Dining & Breakfast Buffet — 07:00 to 23:30)',
      'Bistro Terrace Lounge (Artisanal Coffee, High-Tea & Mocktails — 11:00 to 00:00)',
    ],
    poolAndWellness: 'Temperature-controlled indoor pool (07:00–21:00), boutique fitness suite, and private sauna sessions by appointment.',
    airportShuttleInfo: 'Luxury airport pickup from Allama Iqbal International Airport (20 min drive) at PKR 4,500 each way.',
    parkingInfo: 'Complimentary valet parking for all resident guests.',
    laundryInfo: 'Same-day boutique dry cleaning and steam pressing available daily.',
    earlyCheckInLateOut: 'Flexible early check-in from 11:00 AM subject to occupancy; late check-out until 15:00 available for PKR 6,000.',
    coupleAndIdPolicy: 'Valid CNIC or Passport required for every guest. Married local couples must present CNICs or Nikah Nama.',
    coverImage: PHOTO.boutiqueFacade,
    gallery: [PHOTO.boutiqueFacade, PHOTO.suite1, PHOTO.kingRoom2, PHOTO.apartmentLiving, PHOTO.dining],
    amenities: ['Steps from M.M. Alam Road', 'Heated Indoor Pool', 'The Cube Fine Dining', 'Serviced 2-Bed Residences', 'Valet Parking', 'Fitness Center', 'High-Speed Wi-Fi', '24/7 Butler Desk'],
    cancellationPolicy: 'Free cancellation up to 48 hours prior to arrival. Within 48 hours, 1 night charged.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not permitted; service animals accepted with advance documentation.' },
    smokingPolicy: { allowed: false, notes: '100% non-smoking interiors. Smoking permitted only on designated outdoor terrace.' },
    childPolicy: 'Children under 10 stay free in parents’ room; cribs complimentary.',
    customRules: [
      { title: 'Boutique Quiet Hours', content: 'Please maintain low noise in corridor areas after 23:00.' },
    ],
    promoCode: { code: 'GULBERG10', description: '10% Off Gulberg Boutique Stays', discountType: 'PERCENTAGE', discountValue: 10, maxDiscountAmount: 15000, minNights: 2 },
    rooms: [
      { name: 'Boutique Deluxe King', code: 'NGL-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '38m² designer room styled in warm walnut and Italian marble with plush king bedding and curated minibar.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 38, totalUnits: 14, basePricePerNight: 39000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High-Speed Wi-Fi', 'Italian Marble Bath', 'Smart TV', 'Nespresso', 'Minibar'] },
      { name: 'Executive Gulberg Suite', code: 'NGL-EXC-S', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '54m² corner executive suite featuring private balcony over Gulberg treeline, separate sitting area, and soaking tub.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 54, totalUnits: 8, basePricePerNight: 55000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Private Balcony', 'Soaking Tub', 'Lounge Area', 'Nespresso', 'Complimentary Pressing'], hasTub: true },
      { name: 'Nishat Signature Suite', code: 'NGL-SIG-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '78m² signature suite with dining room, bespoke art pieces, double-vanity marble spa bath, and evening turndown service.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 78, totalUnits: 4, basePricePerNight: 82000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Separate Dining Room', 'Double Vanity Marble Bath', 'Evening Turndown', 'Airport Pickup'], hasTub: true, hasDoubleVanity: true },
      { name: '2-Bedroom Serviced Residence', code: 'NGL-RES-2B', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '120m² luxury family apartment with full modular kitchen, washer/dryer, two en-suite bedrooms, and spacious living salon.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 120, totalUnits: 3, basePricePerNight: 115000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Full Kitchen', 'Washer & Dryer', '2 En-Suite Bedrooms', 'Private Terrace', 'Daily Housekeeping'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Avari Hotels International (Lahore)',
    hotelSlug: 'avari-lahore-group',
    adminFullName: 'Byram Avari Jr.',
    adminEmail: 'admin@avarilahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 282 747',
    propertyName: 'Avari Hotel Lahore',
    propertySlug: 'avari-hotel-lahore',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.84,
    reviewCount: 289,
    isFeaturedOnHome: true,
    featuredPriority: 4,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Distinguished 5-star oasis on Shahrah-e-Quaid-e-Azam set amidst lush manicured gardens. Home to Lahore’s legendary Fujiyama Japanese Teppanyaki and Dynasty Chinese restaurants, an outdoor resort-style pool, floodlit tennis courts, and tranquil resort privacy in central Lahore.',
    address: {
      street: '87 Shahrah-e-Quaid-e-Azam, Fatima Jinnah Road',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54000',
      coordinates: { lat: 31.5553, lng: 74.3316 },
      formattedAddress: '87 Shahrah-e-Quaid-e-Azam, Fatima Jinnah Road, Lahore 54000, Pakistan',
    },
    neighborhood: 'Mall Road / Fatima Jinnah Road',
    nearbyLandmarks: ['Lahore Zoo (2 min walk)', 'Alhamra Arts Council (3 min)', 'Lahore Museum (8 min)', 'Walled City & Badshahi Mosque (18 min)'],
    diningVenues: [
      'Fujiyama (Famous Live Japanese Teppanyaki & Sushi — 12:30–15:30 & 19:00–23:30)',
      'Dynasty (Award-Winning Szechuan & Cantonese — 12:30–23:30)',
      'Kim’s (24-Hour International Buffet & A La Carte)',
      'Tolinton Bar & Lounge (Mocktails & Gourmet Snacks)',
    ],
    poolAndWellness: 'Resort-sized outdoor swimming pool surrounded by palms (07:00–21:00), floodlit tennis courts, health spa, Jacuzzi, steam bath, and modern gym.',
    airportShuttleInfo: '24-hour airport chauffeur service available for PKR 5,500 one-way; complimentary for Business Club & Suite stays.',
    parkingInfo: 'Complimentary secured self-parking and valet service.',
    laundryInfo: 'Full in-house laundry & dry cleaning; 3-hour express pressing available.',
    earlyCheckInLateOut: 'Standard check-in 14:00, check-out 12:00. Avari Business Club includes complimentary 15:00 late check-out.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adult guests. Local married couples must present CNIC or Nikah Nama.',
    coverImage: PHOTO.luxPool,
    gallery: [PHOTO.luxPool, PHOTO.luxLobby, PHOTO.kingRoom1, PHOTO.suite2, PHOTO.dining],
    amenities: ['Fujiyama Teppanyaki Restaurant', 'Dynasty Chinese Dining', 'Resort Outdoor Pool', 'Floodlit Tennis Courts', 'Health Club & Spa', 'Executive Business Lounge', 'Valet Parking', 'Airport Shuttle', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 48 hours prior to arrival. Late cancellation incurs 1-night fee.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed; guide/service dogs permitted with 48h advance notice.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms; outdoor poolside garden zones permit smoking.' },
    childPolicy: 'Kids under 6 stay and eat breakfast free. Kids pool area available under parental supervision.',
    customRules: [
      { title: 'Fujiyama Reservations', content: 'Advance table booking recommended for Fujiyama Teppanyaki live dinner grills.' },
    ],
    rooms: [
      { name: 'World Traveller Standard King', code: 'AVL-STD-K', category: 'STANDARD', viewType: 'GARDEN_VIEW', outdoorSpace: 'NONE', description: '33m² tranquil garden-facing room with orthopedic mattress, work desk, and international breakfast at Kim’s.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 33, totalUnits: 16, basePricePerNight: 35000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Garden View', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar', 'Tea/Coffee Tray'], hasTub: true },
      { name: 'Avari Business Club Room', code: 'AVL-BUS-K', category: 'EXECUTIVE', viewType: 'POOL_VIEW', outdoorSpace: 'NONE', description: '42m² renovated wing room with Avari Business Club Lounge access, evening canapés, complimentary airport pickup, and 2-piece pressing.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 42, totalUnits: 12, basePricePerNight: 48000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Club Lounge Access', 'Free Airport Transfer', 'Pool View', 'Complimentary Pressing', 'Espresso Bar'], hasTub: true },
      { name: 'Lady Avari Executive Suite', code: 'AVL-EXC-S', category: 'SUITE', viewType: 'POOL_VIEW', outdoorSpace: 'BALCONY', description: '66m² serene suite featuring private garden-view balcony, plush sitting salon, marble tub, and VIP check-in.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 66, totalUnits: 6, basePricePerNight: 74000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Private Balcony', 'VIP Check-In', 'Club Lounge Access', 'Marble Tub', 'Separate Salon'], hasTub: true, hasDoubleVanity: true },
      { name: 'Mughal Heritage Suite', code: 'AVL-MUG-S', category: 'PENTHOUSE', viewType: 'GARDEN_VIEW', outdoorSpace: 'TERRACE', description: '130m² heritage luxury suite showcasing carved wood accents, formal dining room, Jacuzzi spa bath, and 24h butler.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 130, totalUnits: 2, basePricePerNight: 135000, mealPlan: 'HALF_BOARD', amenities: ['24h Butler', 'Private Terrace', 'Jacuzzi Spa Bath', 'Airport Chauffeur', 'Formal Dining'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Faletti’s Heritage Hospitality',
    hotelSlug: 'falettis-lahore-group',
    adminFullName: 'Mian Sikandar Hayat',
    adminEmail: 'admin@falettislahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3636 3646',
    propertyName: "Faletti's Hotel Lahore",
    propertySlug: 'falettis-hotel-lahore',
    propertyType: 'BOUTIQUE',
    starRating: 5,
    averageRating: 4.78,
    reviewCount: 196,
    isFeaturedOnHome: true,
    featuredPriority: 5,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Founded in 1880 on Egerton Road, Faletti’s is Lahore’s storied colonial heritage hotel where Quaid-e-Azam Muhammad Ali Jinnah and historic dignitaries stayed. Spread across verdant colonial lawns with arched verandas, heritage suites, and private lawn cottages.',
    address: {
      street: '24-A Egerton Road, Garhi Shahu',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54000',
      coordinates: { lat: 31.5608, lng: 74.3317 },
      formattedAddress: '24-A Egerton Road, Garhi Shahu, Lahore 54000, Pakistan',
    },
    neighborhood: 'Egerton Road / Mall Road Heritage Quarter',
    nearbyLandmarks: ['Punjab Assembly (3 min walk)', 'Alhamra Arts Council (4 min)', 'Shimla Hill (3 min)', 'Lahore Museum (7 min)'],
    diningVenues: [
      'Ziafat Restaurant (Heritage Continental & Pakistani Buffet — 07:00 to 23:00)',
      'Dawat Lawn BBQ (Open-Air Traditional Tandoor & Live Ghazals — 19:30 to 23:30)',
      'Colonial Veranda Tea Salon (Afternoon High-Tea 15:30–18:30)',
    ],
    poolAndWellness: 'Lush walking lawns, boutique fitness center, and traditional Ayurvedic massage treatments by appointment.',
    airportShuttleInfo: 'Airport transfer available for PKR 4,500 one-way (22 min drive).',
    parkingInfo: 'Expansive complimentary gated courtyard parking.',
    laundryInfo: 'Standard and express laundry/ironing available daily from 08:00 to 20:00.',
    earlyCheckInLateOut: 'Early check-in from 10:00 AM available at 40% charge; late check-out up to 14:00 free when occupancy allows.',
    coupleAndIdPolicy: 'Valid CNIC or Passport mandatory for all guests. Married couples require valid ID/Nikah documentation.',
    coverImage: PHOTO.heritageArch,
    gallery: [PHOTO.heritageArch, PHOTO.suite1, PHOTO.kingRoom2, PHOTO.dining, PHOTO.luxLobby],
    amenities: ['Historic 1880 Colonial Architecture', 'Private Lawn Cottages', 'Pet-Friendly Cottages', 'Ziafat & Dawat Lawn BBQ', 'Heritage Veranda Tea Salon', 'Gated Courtyard Parking', 'High-Speed Wi-Fi', 'Fitness Room'],
    cancellationPolicy: 'Free cancellation up to 48 hours before check-in. Cancellations within 48 hours incur 1-night fee.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: true, fee: 3500, notes: 'Small domesticated pets (under 12 kg) are warmly welcomed exclusively in Private Colonial Lawn Cottages for PKR 3,500/stay cleaning fee. Pets are not permitted in main heritage wing indoor dining.' },
    smokingPolicy: { allowed: true, notes: 'Smoking is permitted on private lawn cottage verandas and designated outdoor courtyard zones. Indoor bedrooms remain non-smoking.' },
    childPolicy: 'Children under 8 stay free in existing bedding. Extra bed PKR 4,000/night.',
    customRules: [
      { title: 'Pet-Friendly Lawn Cottages', content: 'Pets must remain leashed on common lawns and are restricted to Private Colonial Lawn Cottage bookings.' },
    ],
    promoCode: { code: 'HERITAGE15', description: '15% Off Historic Faletti’s Stays', discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: 15000, minNights: 2 },
    rooms: [
      { name: 'Heritage Colonial King', code: 'FAL-CLN-K', category: 'STANDARD', viewType: 'COURTYARD_VIEW', outdoorSpace: 'PATIO', description: '36m² high-ceilinged colonial room with teakwood furniture, arched veranda access, and classic breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 36, totalUnits: 14, basePricePerNight: 26000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High Ceilings', 'Veranda Access', 'High-Speed Wi-Fi', 'Tea/Coffee Kettle', 'Smart TV'] },
      { name: 'Executive Garden Room', code: 'FAL-GDN-K', category: 'DELUXE', viewType: 'GARDEN_VIEW', outdoorSpace: 'PATIO', description: '44m² sunlit room overlooking manicured Mughal-style lawns with classic clawfoot soaking tub and sitting alcove.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 10, basePricePerNight: 34000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Lawn View Patio', 'Soaking Tub', 'Sitting Alcove', 'Minibar', 'High-Speed Wi-Fi'], hasTub: true },
      { name: 'Jinnah Legacy Suite', code: 'FAL-LEG-S', category: 'SUITE', viewType: 'GARDEN_VIEW', outdoorSpace: 'BALCONY', description: '74m² restored heritage suite honoring Lahore’s colonial history with study library, chandelier dining salon, and butler service.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Daybed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 74, totalUnits: 4, basePricePerNight: 62000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Heritage Study', 'Private Veranda', 'Butler Service', 'Afternoon High-Tea Included'], hasTub: true, hasDoubleVanity: true },
      { name: 'Private Colonial Lawn Cottage', code: 'FAL-COT-V', category: 'VILLA', viewType: 'GARDEN_VIEW', outdoorSpace: 'PATIO', description: '110m² standalone heritage garden cottage with private fenced lawn, two bedrooms, living room, and pet-friendly access.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 110, totalUnits: 3, basePricePerNight: 95000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Standalone Cottage', 'Pet-Friendly', 'Private Fenced Lawn', 'Smoking Veranda', '2 Bedrooms'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Luxus Grand Hospitality',
    hotelSlug: 'luxus-grand-lahore-group',
    adminFullName: 'Zainab Qureshi',
    adminEmail: 'admin@luxusgrand.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 589 871',
    propertyName: 'Luxus Grand Hotel Lahore',
    propertySlug: 'luxus-grand-hotel-lahore',
    propertyType: 'HOTEL',
    starRating: 4,
    averageRating: 4.74,
    reviewCount: 242,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Contemporary 4-star corporate & family landmark opposite Aiwan-e-Iqbal on Egerton Road. Renowned for its heated indoor pool, generous buffet spreads, spacious family suites, and unbeatable value right next to Mall Road.',
    address: {
      street: '4 Egerton Road, Opposite Aiwan-e-Iqbal, Garhi Shahu',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54000',
      coordinates: { lat: 31.5601, lng: 74.3348 },
      formattedAddress: '4 Egerton Road, Opposite Aiwan-e-Iqbal, Lahore 54000, Pakistan',
    },
    neighborhood: 'Egerton Road / Aiwan-e-Iqbal',
    nearbyLandmarks: ['Aiwan-e-Iqbal (1 min walk)', 'Pearl-Continental / Mall Road (4 min)', 'Lahore Railway Station (10 min)', 'Liberty Market (12 min)'],
    diningVenues: [
      'Cinnamon Restaurant (Complimentary Breakfast Buffet 06:30–10:30, Hi-Tea & Dinner)',
      'Rooftop BBQ Grill (Live Charcoal Specialties — 19:00 to 23:30)',
    ],
    poolAndWellness: 'Heated indoor swimming pool (08:00–21:00; ladies hours 10:00–13:00 Tue/Thu/Sat), gym, and steam room.',
    airportShuttleInfo: 'Complimentary airport pick-and-drop for Executive & Family Suite guests; PKR 3,500 one-way for Deluxe rooms.',
    parkingInfo: 'Free covered valet parking on-site.',
    laundryInfo: 'In-house express laundry and pressing available daily.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00. Early check-in from 10:00 AM charged PKR 5,000 if room ready.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adult guests. Married couples require CNIC/Nikah Nama verification.',
    coverImage: PHOTO.modernTower,
    gallery: [PHOTO.modernTower, PHOTO.kingRoom1, PHOTO.twinRoom, PHOTO.luxPool, PHOTO.dining],
    amenities: ['Heated Indoor Pool', 'Complimentary Breakfast Buffet', 'Rooftop BBQ Grill', 'Fitness Center & Steam', 'Free Valet Parking', 'Airport Shuttle', 'Conference Halls', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours before check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'No pets permitted.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms. Rooftop open-air area permits smoking.' },
    childPolicy: 'Children under 6 stay free with complimentary breakfast. Extra mattress PKR 3,000/night.',
    customRules: [
      { title: 'Group & Delegation Check-In', content: 'Dedicated fast-track corporate check-in desk for 5+ room bookings.' },
    ],
    promoCode: { code: 'STAY2000', description: 'PKR 2,000 Off Any Stay at Luxus Grand', discountType: 'FIXED_AMOUNT', discountValue: 2000, minNights: 1 },
    rooms: [
      { name: 'Deluxe King Room', code: 'LUX-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '30m² crisp modern king room with blackout curtains, work desk, walk-in rain shower, and full breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 30, totalUnits: 22, basePricePerNight: 21500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Complimentary Breakfast', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar', 'Rain Shower'] },
      { name: 'Deluxe Twin Room', code: 'LUX-DLX-T', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '32m² twin-bedded business room ideal for colleagues or friends visiting Lahore.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '2 Twin Beds', primaryBed: 'Twin', bedCount: 2, roomSizeSqm: 32, totalUnits: 16, basePricePerNight: 22500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2 Twin Beds', 'Complimentary Breakfast', 'Work Desk', 'High-Speed Wi-Fi', 'Safe'] },
      { name: 'Executive Corporate Suite', code: 'LUX-EXC-S', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '48m² corporate suite with meeting sofa lounge, complimentary airport transfer, and espresso bar.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 48, totalUnits: 8, basePricePerNight: 34000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Free Airport Transfer', 'Separate Lounge', 'Espresso Maker', 'Bathtub', 'High-Speed Wi-Fi'], hasTub: true },
      { name: 'Grand Family Suite', code: 'LUX-FAM-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '72m² interconnecting two-room family suite sleeping up to 5 guests comfortably with balcony and dining table.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 72, totalUnits: 5, basePricePerNight: 48000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2 Rooms Connected', 'Family Dining Area', 'Free Airport Transfer', 'Private Balcony'], hasTub: true },
    ],
  },

  {
    hotelName: 'Ramada by Wyndham Lahore',
    hotelSlug: 'ramada-lahore-gulberg-group',
    adminFullName: 'Kamran Siddiqui',
    adminEmail: 'admin@ramadalahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 726 232',
    propertyName: 'Ramada by Wyndham Lahore Gulberg II',
    propertySlug: 'ramada-lahore-gulberg',
    propertyType: 'HOTEL',
    starRating: 4,
    averageRating: 4.72,
    reviewCount: 210,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Internationally standardized Wyndham hotel in the commercial heart of Gulberg II. Features a temperature-controlled indoor pool, steam & sauna wellness center, La Brasserie restaurant, and prime access to Main Boulevard, Liberty Market, and Gaddafi Stadium.',
    address: {
      street: '111-B Block H, Gulberg II',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54660',
      coordinates: { lat: 31.5224, lng: 74.3497 },
      formattedAddress: '111-B Block H, Gulberg II, Lahore 54660, Pakistan',
    },
    neighborhood: 'Gulberg II / Main Boulevard',
    nearbyLandmarks: ['Main Boulevard Gulberg (2 min)', 'Liberty Market (5 min)', 'Gaddafi Stadium (7 min)', 'Fortress Stadium (10 min)'],
    diningVenues: [
      'La Brasserie (International Buffet Breakfast 06:30–10:30, Lunch & Dinner)',
      'Sky Terrace BBQ & Cafe (18:00–23:30)',
    ],
    poolAndWellness: 'Indoor heated swimming pool (07:00–21:00), fully equipped gym, sauna, and steam room.',
    airportShuttleInfo: 'Airport pickup/drop-off PKR 4,000 one-way (20 minutes from Allama Iqbal International Airport).',
    parkingInfo: 'Complimentary underground self-parking and valet.',
    laundryInfo: 'Same-day laundry and dry-cleaning service.',
    earlyCheckInLateOut: 'Early check-in subject to availability; Wyndham standard late check-out until 14:00 available on request.',
    coupleAndIdPolicy: 'Government-issued original CNIC or Passport required for all adult guests. Unmarried local couples are not permitted per local hotel regulations.',
    coverImage: PHOTO.businessRoom,
    gallery: [PHOTO.businessRoom, PHOTO.luxLobby, PHOTO.twinRoom, PHOTO.luxPool, PHOTO.dining],
    amenities: ['Wyndham International Standards', 'Indoor Heated Pool', 'Sauna & Steam Room', 'La Brasserie Buffet', 'Fitness Center', 'Underground Parking', 'Airport Shuttle', 'High-Speed Fiber Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours before arrival.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets not allowed; certified service animals welcome.' },
    smokingPolicy: { allowed: false, notes: '100% smoke-free hotel rooms. Designated outdoor terrace smoking area.' },
    childPolicy: 'Children under 7 stay free with parents.',
    customRules: [
      { title: 'Stadium Match Days', content: 'Advance airport/stadium transfer booking advised during PSL & international cricket matches at Gaddafi Stadium.' },
    ],
    rooms: [
      { name: 'Superior King Room', code: 'RAM-SUP-K', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '31m² international-standard king room with ergonomic office desk, plush pillow-top bedding, and full buffet breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 31, totalUnits: 20, basePricePerNight: 24000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High-Speed Wi-Fi', 'Work Desk', 'Smart TV', 'Coffee Maker', 'In-Room Safe'] },
      { name: 'Deluxe Twin Room', code: 'RAM-DLX-T', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '34m² twin guestroom tailored for corporate teams and traveling companions.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '2 Twin Beds', primaryBed: 'Twin', bedCount: 2, roomSizeSqm: 34, totalUnits: 14, basePricePerNight: 25500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2 Twin Beds', 'High-Speed Wi-Fi', 'Minibar', 'Rain Shower', 'Ironing Board'] },
      { name: 'Executive Business King', code: 'RAM-EXC-K', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '42m² high-floor executive room with lounge seating, espresso machine, and 2 complimentary laundry pressings per stay.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 42, totalUnits: 8, basePricePerNight: 33000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High Floor View', 'Espresso Machine', 'Free Pressing (2 pcs)', 'Late Check-Out 14:00'], hasTub: true },
      { name: 'Ramada Diplomatic Suite', code: 'RAM-DIP-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '68m² executive suite with boardroom-style dining table, master king bedroom, Jacuzzi bath, and private city balcony.', maxOccupancy: { adults: 3, children: 2 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 68, totalUnits: 4, basePricePerNight: 54000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Separate Living Room', 'Jacuzzi Bath', 'Private Balcony', 'Airport Transfer Included'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Indigo Heights Hospitality',
    hotelSlug: 'indigo-heights-lahore-group',
    adminFullName: 'Omer Farooq Cheema',
    adminEmail: 'admin@indigoheights.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3578 9101',
    propertyName: 'Indigo Heights Hotel & Suites',
    propertySlug: 'indigo-heights-lahore',
    propertyType: 'BOUTIQUE',
    starRating: 4,
    averageRating: 4.81,
    reviewCount: 184,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Architectural vertical-garden boutique hotel & luxury serviced suites on Noor Jehan Road in Gulberg III. Features a stunning rooftop pool with skyline views, specialty cafes, fitness studio, and spacious 1- and 2-bedroom family suites with kitchenettes.',
    address: {
      street: '3-C3 Noor Jehan Road, Gulberg III',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54660',
      coordinates: { lat: 31.5105, lng: 74.3484 },
      formattedAddress: '3-C3 Noor Jehan Road, Gulberg III, Lahore 54660, Pakistan',
    },
    neighborhood: 'Gulberg III / Liberty & M.M. Alam Road',
    nearbyLandmarks: ['Liberty Roundabout (3 min)', 'M.M. Alam Road (3 min)', 'Gaddafi Stadium (5 min)', 'Hafeez Centre (4 min)'],
    diningVenues: [
      'Skyline Rooftop Cafe & Grill (Pan-Asian, Steaks & Coffee — 08:00 to 01:00)',
      'Indigo Breakfast Terrace (07:00 to 10:30)',
    ],
    poolAndWellness: 'Rooftop temperature-controlled swimming pool overlooking Gulberg (08:00–22:00), modern gym, and wellness spa.',
    airportShuttleInfo: 'Airport pickup PKR 3,800 one-way (20 min drive).',
    parkingInfo: 'Complimentary basement parking with 24/7 security.',
    laundryInfo: 'In-room washer available in 1- & 2-bedroom suites; full hotel laundry service for all rooms.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00; late check-out until 15:00 for PKR 4,500.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for every adult guest. Married couples must show valid CNIC/Nikah Nama.',
    coverImage: PHOTO.rooftopPool,
    gallery: [PHOTO.rooftopPool, PHOTO.apartmentLiving, PHOTO.kingRoom2, PHOTO.suite1, PHOTO.boutiqueFacade],
    amenities: ['Vertical Garden Architecture', 'Rooftop Pool & Skyline Lounge', 'Kitchenette Family Apartments', 'Fitness Center', 'Free Basement Parking', 'High-Speed Fiber Wi-Fi', '24/7 Reception'],
    cancellationPolicy: 'Free cancellation up to 48 hours before arrival.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed.' },
    smokingPolicy: { allowed: true, notes: 'Smoking permitted strictly on private suite balconies and the rooftop terrace; indoor suites are non-smoking.' },
    childPolicy: 'Children under 10 stay free in existing bedding. Extra bed PKR 3,500/night.',
    customRules: [
      { title: 'Long-Stay Family Discounts', content: 'Stays of 7+ nights in 1- and 2-Bedroom Suites include complimentary grocery concierge.' },
    ],
    promoCode: { code: 'INDIGO12', description: '12% Off Gulberg Suites at Indigo Heights', discountType: 'PERCENTAGE', discountValue: 12, maxDiscountAmount: 10000, minNights: 2 },
    rooms: [
      { name: 'Indigo Deluxe King', code: 'IND-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '30m² contemporary boutique king room with smart lighting, rain shower, and breakfast at Indigo Terrace.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 30, totalUnits: 16, basePricePerNight: 19500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Smart Lighting', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar', 'Rain Shower'] },
      { name: 'Executive Balcony Suite', code: 'IND-BAL-S', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '44m² vertical-garden balcony suite with espresso counter, lounge couch, and city skyline outlook.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 10, basePricePerNight: 29000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Vertical Garden Balcony', 'Lounge Area', 'Espresso Machine', 'Smart TV', 'High-Speed Wi-Fi'] },
      { name: '1-Bedroom Vertical Garden Apartment', code: 'IND-APT-1B', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '60m² serviced apartment with full kitchenette, microwave, fridge, washer, separate bedroom, and balcony.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 60, totalUnits: 8, basePricePerNight: 36000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Full Kitchenette', 'In-Unit Washer', 'Private Balcony', 'Dining Table', 'High-Speed Wi-Fi'] },
      { name: '2-Bedroom Sky Family Residence', code: 'IND-APT-2B', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '96m² spacious two-bedroom family residence with living/dining room, full kitchen, two bathrooms, and sky terrace.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 96, totalUnits: 4, basePricePerNight: 52000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2 Bedrooms', 'Full Kitchen', 'In-Unit Washer', 'Sky Terrace', 'Rooftop Pool Access'], hasTub: true },
    ],
  },

  {
    hotelName: 'Best Western Premier Lahore',
    hotelSlug: 'best-western-premier-lahore-group',
    adminFullName: 'Salman Javed',
    adminEmail: 'admin@bwpremierlahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3578 8800',
    propertyName: 'Best Western Premier Hotel Gulberg Lahore',
    propertySlug: 'best-western-premier-gulberg',
    propertyType: 'HOTEL',
    starRating: 4,
    averageRating: 4.76,
    reviewCount: 165,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Upscale international Best Western Premier hotel on Main Boulevard Gulberg II. Combines crisp modern rooms, a rooftop infinity pool overlooking Lahore’s boulevard skyline, high-speed business connectivity, and refined buffet dining.',
    address: {
      street: '54-A Main Boulevard, Gulberg II',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54660',
      coordinates: { lat: 31.5204, lng: 74.3481 },
      formattedAddress: '54-A Main Boulevard, Gulberg II, Lahore 54660, Pakistan',
    },
    neighborhood: 'Main Boulevard Gulberg II',
    nearbyLandmarks: ['Main Boulevard Corporate Hub (0 min)', 'Liberty Market (4 min)', 'Pace & Gulberg Galleria (3 min)', 'Allama Iqbal Airport (20 min)'],
    diningVenues: [
      'The Boulevard Kitchen (International Breakfast 06:30–10:30, Corporate Lunch & Dinner)',
      'Rooftop Infinity Lounge (Coffee, Mocktails & Grill — 16:00 to 23:30)',
    ],
    poolAndWellness: 'Rooftop infinity swimming pool (08:00–21:00) and 24-hour cardiovascular fitness studio.',
    airportShuttleInfo: 'Airport sedan pickup PKR 4,000 one-way; advance flight number required.',
    parkingInfo: 'Complimentary valet parking on Main Boulevard entrance.',
    laundryInfo: 'Same-day dry cleaning and pressing.',
    earlyCheckInLateOut: 'Standard 14:00 check-in / 12:00 check-out.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adults; married local couples require spouse verification.',
    coverImage: PHOTO.modernTower,
    gallery: [PHOTO.modernTower, PHOTO.kingRoom1, PHOTO.twinRoom, PHOTO.rooftopPool, PHOTO.businessRoom],
    amenities: ['Rooftop Infinity Pool', 'Main Boulevard Location', '24/7 Fitness Studio', 'Corporate Business Center', 'Complimentary Breakfast', 'Valet Parking', 'High-Speed Fiber Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours prior to check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not permitted.' },
    smokingPolicy: { allowed: false, notes: '100% smoke-free property.' },
    childPolicy: 'Children under 6 stay free in existing bedding.',
    customRules: [
      { title: 'Corporate Express Billing', content: 'GST-compliant corporate invoices generated instantly upon check-out.' },
    ],
    rooms: [
      { name: 'Premier King Room', code: 'BWP-PRM-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '32m² polished Main Boulevard king room with rain shower, ergonomic chair, and international breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 32, totalUnits: 18, basePricePerNight: 23000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High-Speed Wi-Fi', 'Smart TV', 'Work Desk', 'Minibar', 'In-Room Safe'] },
      { name: 'Premier Twin Room', code: 'BWP-PRM-T', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '34m² twin corporate room with two comfortable twin beds and soundproof windows.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '2 Twin Beds', primaryBed: 'Twin', bedCount: 2, roomSizeSqm: 34, totalUnits: 12, basePricePerNight: 24000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2 Twin Beds', 'Soundproof Glazing', 'High-Speed Wi-Fi', 'Tea/Coffee Maker'] },
      { name: 'Executive Boulevard Suite', code: 'BWP-EXC-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '58m² corner suite featuring wrap-around boulevard views, separate lounge, espresso bar, and bathtub.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 58, totalUnits: 6, basePricePerNight: 39500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Boulevard View Balcony', 'Separate Lounge', 'Espresso Machine', 'Bathtub'], hasTub: true },
    ],
  },

  {
    hotelName: 'Avari Xpress Hotels (Gulberg)',
    hotelSlug: 'avari-xpress-gulberg-group',
    adminFullName: 'Nadia Kamran',
    adminEmail: 'admin@avarixpressgulberg.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3575 7991',
    propertyName: 'Avari Xpress Gulberg Lahore',
    propertySlug: 'avari-xpress-gulberg',
    propertyType: 'HOTEL',
    starRating: 4,
    averageRating: 4.65,
    reviewCount: 230,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Smart, reliable mid-range business hotel by the Avari Group on Main Boulevard Gulberg II. Built for savvy corporate travelers and weekenders wanting spotless Avari bedding, fast Wi-Fi, complimentary buffet breakfast, and walkable access to Liberty Market at a sharp price.',
    address: {
      street: '13-K Main Boulevard, Gulberg II',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54660',
      coordinates: { lat: 31.5191, lng: 74.3491 },
      formattedAddress: '13-K Main Boulevard, Gulberg II, Lahore 54660, Pakistan',
    },
    neighborhood: 'Gulberg II / Near Liberty & Model Town Link',
    nearbyLandmarks: ['Liberty Market (5 min)', 'Model Town Park (10 min)', 'Main Boulevard Banks & Offices (1 min)', 'Gaddafi Stadium (6 min)'],
    diningVenues: [
      'Xpress Cafe (Complimentary Pakistani & Continental Breakfast 06:30–10:30, All-Day Sandwiches & Curries)',
    ],
    poolAndWellness: 'Compact cardio fitness room (06:00–22:00). Guests may purchase day-pass access to sister property Avari Lahore pool.',
    airportShuttleInfo: 'Airport transfer available for PKR 3,200 one-way.',
    parkingInfo: 'Complimentary on-site surface parking.',
    laundryInfo: 'Express 6-hour pressing & laundry service.',
    earlyCheckInLateOut: 'Fast express check-in; late check-out up to 13:30 complimentary when available.',
    coupleAndIdPolicy: 'Valid CNIC or Passport required for all guests; married local couples require spouse CNIC or Nikah Nama.',
    coverImage: PHOTO.cozyBudget,
    gallery: [PHOTO.cozyBudget, PHOTO.businessRoom, PHOTO.twinRoom, PHOTO.kingRoom2],
    amenities: ['Avari Group Standards', 'Complimentary Buffet Breakfast', 'Fast Fiber Wi-Fi', 'Cardio Gym', 'Free Parking', '24/7 Front Desk', 'Express Check-In/Out'],
    cancellationPolicy: 'Free cancellation up to 24 hours before check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed.' },
    smokingPolicy: { allowed: true, notes: 'Selected smoking-designated rooms available on the 3rd floor upon request; all other floors non-smoking.' },
    childPolicy: 'Children under 6 stay free in existing bedding.',
    customRules: [
      { title: 'Express Value Format', content: 'Designed for streamlined comfort with complimentary breakfast and high-speed Wi-Fi included in every rate.' },
    ],
    rooms: [
      { name: 'Xpress Smart King', code: 'AXG-SMK-1', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '24m² crisp, smartly laid-out king room with Avari plush mattress, rain shower, and breakfast included.', maxOccupancy: { adults: 2, children: 0 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 24, totalUnits: 24, basePricePerNight: 14500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Complimentary Breakfast', 'Fast Wi-Fi', 'Smart TV', 'Work Desk', 'Electric Kettle'] },
      { name: 'Xpress Twin Business', code: 'AXG-TWN-2', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '26m² spotless twin room designed for two corporate travelers.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '2 Twin Beds', primaryBed: 'Twin', bedCount: 2, roomSizeSqm: 26, totalUnits: 14, basePricePerNight: 15500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2 Twin Beds', 'Complimentary Breakfast', 'Fast Wi-Fi', 'Safe', 'Workstation'] },
      { name: 'Xpress Executive Studio', code: 'AXG-EXC-3', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '36m² larger corner studio with lounge armchair, mini-fridge, and late check-out.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed + Sofa', primaryBed: 'King', bedCount: 1, roomSizeSqm: 36, totalUnits: 6, basePricePerNight: 22000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Extra Living Space', 'Mini-Fridge', 'Complimentary Breakfast', 'Late Check-Out 13:30'] },
    ],
  },

  {
    hotelName: 'Penta Square Residences DHA',
    hotelSlug: 'penta-square-dha-group',
    adminFullName: 'Bilal Mansoor',
    adminEmail: 'admin@pentasquaredha.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3718 4500',
    propertyName: 'Penta Square Signature Apartments DHA',
    propertySlug: 'penta-square-dha-lahore',
    propertyType: 'APARTMENT',
    starRating: 4,
    averageRating: 4.83,
    reviewCount: 149,
    checkInTime: '15:00',
    checkOutTime: '12:00',
    description:
      'Upscale contemporary serviced apartments in Penta Square, DHA Phase 5 — just 10 minutes from Allama Iqbal International Airport. Ideal for families, overseas Pakistanis, and extended stays with full kitchens, in-unit laundry, 24/7 gated security, and Imtiaz Super Market right downstairs.',
    address: {
      street: 'Penta Square, Sector C, DHA Phase 5',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54792',
      coordinates: { lat: 31.4628, lng: 74.4079 },
      formattedAddress: 'Penta Square, Sector C, DHA Phase 5, Lahore 54792, Pakistan',
    },
    neighborhood: 'DHA Phase 5 (Near Airport & Ring Road)',
    nearbyLandmarks: ['Allama Iqbal International Airport (10 min)', 'LUMS University (4 min)', 'DHA Phase 5 & Phase 6 Raya Golf Club (8 min)', 'Imtiaz Super Market & Cafes (Ground Floor)'],
    diningVenues: [
      'Direct ground-floor mall access to Second Cup, Gloria Jean’s, gourmet bakeries, and Imtiaz Super Market',
      'Full private kitchens in every apartment for home-style cooking',
    ],
    poolAndWellness: 'Residents-only fitness gym, landscaped courtyard terrace, and jogging paths around DHA Phase 5 park.',
    airportShuttleInfo: 'Quick 10-minute airport pickup arranged on request for PKR 2,500 one-way.',
    parkingInfo: 'Complimentary dedicated basement parking bay per apartment with keycard lift access.',
    laundryInfo: 'Every apartment includes its own automatic washing machine, drying rack, and steam iron free of charge.',
    earlyCheckInLateOut: 'Self check-in smart lock code provided at 15:00; early arrival from 12:00 free when available.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for registration with Penta Square building security. Families & overseas travelers warmly welcomed.',
    coverImage: PHOTO.apartmentLiving,
    gallery: [PHOTO.apartmentLiving, PHOTO.penthouse, PHOTO.kingRoom1, PHOTO.suite1],
    amenities: ['Full Equipped Kitchen', 'In-Unit Washing Machine', 'Pet-Friendly Apartments', '10 Min from Lahore Airport', 'Free Basement Parking', '24/7 Smart-Lock Security', 'Resident Gym', 'High-Speed Fiber Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 48 hours prior to check-in.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: true, fee: 2500, notes: 'Pet-friendly! Trained cats and small dogs (up to 15 kg) allowed with PKR 2,500 deep-cleaning fee per stay.' },
    smokingPolicy: { allowed: true, notes: 'Smoking permitted on private apartment balconies only; indoor rooms are smoke-free.' },
    childPolicy: 'Families welcome! Children of all ages stay free in existing beds; high chairs and baby cots available.',
    customRules: [
      { title: 'Residential Quiet Hours', content: 'Penta Square is a peaceful luxury residential complex — please avoid loud parties after 23:00.' },
    ],
    promoCode: { code: 'DHASTAY10', description: '10% Off DHA Phase 5 Serviced Apartments', discountType: 'PERCENTAGE', discountValue: 10, maxDiscountAmount: 10000, minNights: 3 },
    rooms: [
      { name: 'Signature Studio Apartment', code: 'PNT-STD-0', category: 'STANDARD', viewType: 'COURTYARD_VIEW', outdoorSpace: 'BALCONY', description: '42m² designer studio with king bed, full kitchenette, automatic washer, smart TV, and balcony.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 42, totalUnits: 12, basePricePerNight: 16500, mealPlan: 'ROOM_ONLY', amenities: ['Full Kitchenette', 'Washing Machine', 'Private Balcony', 'Fiber Wi-Fi', 'Smart Lock', 'Free Parking'] },
      { name: '1-Bedroom Luxury DHA Suite', code: 'PNT-APT-1', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '68m² one-bedroom serviced apartment with separate living salon, full kitchen with stove/fridge/microwave, and dining area.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 68, totalUnits: 10, basePricePerNight: 23500, mealPlan: 'ROOM_ONLY', amenities: ['Full Kitchen', 'In-Unit Laundry', 'Separate Living Room', 'Pet-Friendly', 'Balcony', 'Fiber Wi-Fi'] },
      { name: '2-Bedroom Executive Family Penthouse', code: 'PNT-APT-2', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '115m² corner family residence with two en-suite bedrooms, full modern kitchen, laundry, and panoramic DHA terrace.', maxOccupancy: { adults: 5, children: 2 }, bedConfig: '2 King Beds + Sofa Bed', primaryBed: 'King', bedCount: 2, roomSizeSqm: 115, totalUnits: 5, basePricePerNight: 38000, mealPlan: 'ROOM_ONLY', amenities: ['2 En-Suite Bedrooms', 'Full Kitchen & Dishwasher', 'Washing Machine', 'Large Terrace', 'Pet-Friendly'], hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Nine Tree Hospitality Lahore',
    hotelSlug: 'nine-tree-lahore-group',
    adminFullName: 'Hassan Raza Bokhari',
    adminEmail: 'admin@ninetreelahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3577 4555',
    propertyName: 'Nine Tree Luxury Hotel & Suites Lahore',
    propertySlug: 'nine-tree-luxury-lahore',
    propertyType: 'BOUTIQUE',
    starRating: 4,
    averageRating: 4.79,
    reviewCount: 172,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Minimalist designer boutique hotel in Gulberg III near Liberty Chowk. Celebrated for Scandinavian-inspired serene interiors, a rooftop garden cafe, complimentary airport pickup, and rejuvenating spa massage suites.',
    address: {
      street: '74-B2 Main Boulevard, Gulberg III',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54660',
      coordinates: { lat: 31.5112, lng: 74.3446 },
      formattedAddress: '74-B2 Main Boulevard, Gulberg III, Lahore 54660, Pakistan',
    },
    neighborhood: 'Gulberg III / Liberty Chowk',
    nearbyLandmarks: ['Liberty Market (2 min walk)', 'Gaddafi Stadium (4 min)', 'M.M. Alam Road (4 min)', 'Centre Point Tower (5 min)'],
    diningVenues: [
      'The Olive Rooftop Cafe (Continental, Wood-Fired Pizza & Breakfast — 07:00 to 00:00)',
    ],
    poolAndWellness: 'Boutique wellness spa offering Swedish & deep-tissue massage therapy (10:00–22:00) and cardio fitness room.',
    airportShuttleInfo: 'Complimentary one-way airport pickup for stays of 2+ nights (PKR 3,000 otherwise).',
    parkingInfo: 'Complimentary secured valet parking.',
    laundryInfo: 'Same-day laundry and garment steaming available.',
    earlyCheckInLateOut: 'Early check-in from 11:00 AM complimentary when available.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adults; married couples must provide CNIC/Nikah Nama.',
    coverImage: PHOTO.kingRoom2,
    gallery: [PHOTO.kingRoom2, PHOTO.boutiqueFacade, PHOTO.suite1, PHOTO.spa],
    amenities: ['Minimalist Boutique Design', 'Rooftop Garden Cafe', 'Wellness Massage Spa', 'Free Airport Pickup (2+ Nights)', 'Liberty Market 2 Min Walk', 'Valet Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours before check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not permitted.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking indoor rooms; rooftop terrace has an open-air smoking corner.' },
    childPolicy: 'Children under 8 stay free with parents.',
    customRules: [
      { title: 'Boutique Spa Booking', content: 'Reserve spa massage sessions at least 2 hours prior through front desk.' },
    ],
    rooms: [
      { name: 'Deluxe Urban King', code: 'NT-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '29m² tranquil minimalist king room with warm oak millwork, rainfall shower, and complimentary breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 29, totalUnits: 16, basePricePerNight: 18000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Minimalist Decor', 'Complimentary Breakfast', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar'] },
      { name: 'Junior Balcony Suite', code: 'NT-JNR-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '46m² boutique balcony suite with lounge seating, espresso machine, and freestanding bath.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 46, totalUnits: 8, basePricePerNight: 26500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Private Balcony', 'Freestanding Tub', 'Espresso Bar', 'Lounge Seating'], hasTub: true },
      { name: 'Nine Tree Penthouse Suite', code: 'NT-PNT-S', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '84m² top-floor designer penthouse with wrap-around terrace overlooking Liberty & Gaddafi Stadium.', maxOccupancy: { adults: 4, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 84, totalUnits: 3, basePricePerNight: 44000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Panoramic Terrace', 'Free Airport Transfer', 'Designer Lounge', 'Deep Soaking Tub'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Hotel Nova Hospitality Johar Town',
    hotelSlug: 'hotel-nova-johar-town-group',
    adminFullName: 'Farhan Gill',
    adminEmail: 'admin@hotelnovalahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 3531 2244',
    propertyName: 'Hotel Nova Johar Town (Near Expo & Emporium)',
    propertySlug: 'hotel-nova-johar-town',
    propertyType: 'HOTEL',
    starRating: 3,
    averageRating: 4.58,
    reviewCount: 138,
    checkInTime: '13:00',
    checkOutTime: '12:00',
    description:
      'Highly rated clean, budget-friendly 3-star hotel just 3 minutes from Emporium Mall and Lahore Expo Centre. Offers crisp air-conditioned rooms, complimentary Pakistani breakfast, free basement parking, and spacious family rooms without 5-star prices.',
    address: {
      street: 'Plot 412, Block G-1, Abdul Haque Road, Johar Town',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54782',
      coordinates: { lat: 31.4692, lng: 74.2698 },
      formattedAddress: 'Plot 412, Block G-1, Abdul Haque Road, Johar Town, Lahore 54782, Pakistan',
    },
    neighborhood: 'Johar Town / Near Emporium Mall & Expo Centre',
    nearbyLandmarks: ['Emporium Mall (3 min)', 'Lahore Expo Centre (4 min)', 'Doctors Hospital (5 min)', 'Shaukat Khanum Hospital (7 min)'],
    diningVenues: [
      'Nova Dining Lounge (Complimentary Breakfast 07:00–10:00 — Halwa Puri, Omelettes, Paratha & Chai; Room Service until 23:00)',
    ],
    poolAndWellness: 'No swimming pool on-site; quiet lobby lounge and walkable access to Johar Town Block G parks.',
    airportShuttleInfo: 'Budget airport taxi pickup arranged for PKR 2,500 one-way.',
    parkingInfo: 'Complimentary covered basement parking.',
    laundryInfo: 'Affordable laundry service — PKR 200 per shirt/trouser wash & iron.',
    earlyCheckInLateOut: 'Generous 13:00 check-in; early check-in from 10:00 AM PKR 2,000 if available.',
    coupleAndIdPolicy: 'Valid CNIC or Passport mandatory for all guests. Families, medical visitors (Doctors/Shaukat Khanum), and Expo attendees warmly welcomed.',
    coverImage: PHOTO.cozyBudget,
    gallery: [PHOTO.cozyBudget, PHOTO.twinRoom, PHOTO.businessRoom],
    amenities: ['3 Min to Emporium & Expo', 'Budget-Friendly Value', 'Complimentary Desi & Continental Breakfast', 'Free Basement Parking', '24/7 Backup Generator', 'High-Speed Wi-Fi', 'Family Quadruple Rooms'],
    cancellationPolicy: 'Free cancellation up to 24 hours before check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms; ground courtyard designated for smoking.' },
    childPolicy: 'Children under 8 stay free with parents. Extra mattress PKR 1,500/night.',
    customRules: [
      { title: 'Hospital & Expo Guest Support', content: 'Priority early breakfast boxes available from 06:00 AM for guests visiting nearby hospitals or Expo Centre.' },
    ],
    rooms: [
      { name: 'Budget Standard Queen', code: 'NOV-STD-Q', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '22m² spotless air-conditioned queen room with attached hot-water bath, fiber Wi-Fi, and complimentary breakfast.', maxOccupancy: { adults: 2, children: 0 }, bedConfig: '1 Queen Bed', primaryBed: 'Queen', bedCount: 1, roomSizeSqm: 22, totalUnits: 18, basePricePerNight: 8500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Complimentary Breakfast', 'High-Speed Wi-Fi', 'LED TV', 'Inverter AC', 'Free Parking'] },
      { name: 'Deluxe Executive King', code: 'NOV-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '28m² upgraded king room with work desk, mini-fridge, electric kettle, and street view.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 28, totalUnits: 12, basePricePerNight: 11500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Mini-Fridge', 'Tea Kettle', 'Complimentary Breakfast', 'Work Desk', 'High-Speed Wi-Fi'] },
      { name: 'Family Quadruple Suite', code: 'NOV-FAM-4', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '42m² value family suite with one king bed and two twin beds — comfortably sleeps 4 adults + 1 child.', maxOccupancy: { adults: 4, children: 1 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 42, totalUnits: 6, basePricePerNight: 16500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Sleeps 4 Adults', 'Complimentary Breakfast', 'Balcony', 'Mini-Fridge', 'High-Speed Wi-Fi'] },
    ],
  },

  {
    hotelName: 'Royal Swiss Hospitality Lahore',
    hotelSlug: 'royal-swiss-lahore-group',
    adminFullName: 'Chaudhry Imran Akram',
    adminEmail: 'admin@royalswisslahore.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 42 111 794 771',
    propertyName: 'Royal Swiss Lahore (Airport & Cantt)',
    propertySlug: 'royal-swiss-lahore',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.82,
    reviewCount: 205,
    isFeaturedOnHome: true,
    featuredPriority: 6,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      '5-star luxury airport hotel positioned literally 2 minutes opposite Allama Iqbal International Airport in Lahore Cantt. Engineered with triple-glazed acoustic windows, complimentary 24/7 airport shuttle, serene courtyard pool, Swiss Bistro fine dining, and rapid access to DHA & Ring Road.',
    address: {
      street: 'Opposite Allama Iqbal International Airport, Airport Road, Cantt',
      city: 'Lahore',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '54810',
      coordinates: { lat: 31.5216, lng: 74.4036 },
      formattedAddress: 'Opposite Allama Iqbal International Airport, Cantt, Lahore 54810, Pakistan',
    },
    neighborhood: 'Airport Road / Lahore Cantt & DHA',
    nearbyLandmarks: ['Allama Iqbal International Airport (2 min complimentary shuttle)', 'DHA Phase 5 & Phase 6 (8 min)', 'Fortress Stadium (12 min)', 'Ring Road Interchange (2 min)'],
    diningVenues: [
      'Swiss Bistro (International & Continental Fine Dining — 24 Hours for Flight Arrivals)',
      'Desi Tadka (Authentic Lahori Cuisine — 12:30 to 23:30)',
      'Swiss Patisserie & Chocolatier (07:00 to 23:00)',
    ],
    poolAndWellness: 'Outdoor temperature-controlled courtyard swimming pool (07:00–21:00), 24-hour gym, sauna, and jet-lag recovery spa.',
    airportShuttleInfo: 'COMPLIMENTARY 24/7 private shuttle to/from Allama Iqbal International Airport (runs on demand in 2 minutes for ALL room types!).',
    parkingInfo: 'Complimentary long-term secured airport guest parking and valet.',
    laundryInfo: '2-hour express flight-crew & business pressing available 24/7.',
    earlyCheckInLateOut: 'Transit-friendly 6-hour day-use extensions available; complimentary 14:00 late check-out for Executive & Suite guests.',
    coupleAndIdPolicy: 'Original CNIC or Passport required at check-in; airline crew & international transit guests welcome 24/7.',
    coverImage: PHOTO.luxLobby,
    gallery: [PHOTO.luxLobby, PHOTO.luxPool, PHOTO.kingRoom1, PHOTO.penthouse, PHOTO.dining],
    amenities: ['2 Min to Lahore Airport', 'Free 24/7 Airport Shuttle', 'Triple-Glazed Soundproof Rooms', 'Outdoor Courtyard Pool', '24-Hour Swiss Bistro', 'Jet-Lag Spa & Sauna', 'Free Valet Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours prior to check-in (flexible flight-delay adjustments honored).',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed; certified service animals welcome.' },
    smokingPolicy: { allowed: false, notes: '100% smoke-free rooms; outdoor courtyard lounge allows smoking.' },
    childPolicy: 'Children under 8 stay free with parents.',
    customRules: [
      { title: 'Flight Arrival Shuttle', content: 'Share your flight number in Special Requests for complimentary arrival meet-and-greet at Allama Iqbal Airport.' },
    ],
    promoCode: { code: 'AIRPORT10', description: '10% Off Royal Swiss Airport Stays', discountType: 'PERCENTAGE', discountValue: 10, maxDiscountAmount: 12000, minNights: 1 },
    rooms: [
      { name: 'Swiss Classic King', code: 'RSW-CLS-K', category: 'STANDARD', viewType: 'COURTYARD_VIEW', outdoorSpace: 'NONE', description: '35m² triple-glazed soundproof luxury room with plush Swiss linens, free 24/7 airport shuttle, and breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 35, totalUnits: 20, basePricePerNight: 31000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Free 24/7 Airport Shuttle', 'Triple-Glazed Soundproofing', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar'] },
      { name: 'Runway View Executive', code: 'RSW-EXC-K', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '44m² upper-floor executive room overlooking runway & Cantt greens with espresso bar and complimentary pressing.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 12, basePricePerNight: 41000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Free Airport Shuttle', 'Runway View', 'Espresso Machine', 'Late Check-Out 14:00', 'Bathtub'], hasTub: true },
      { name: 'Ambassador Suite', code: 'RSW-AMB-S', category: 'SUITE', viewType: 'POOL_VIEW', outdoorSpace: 'BALCONY', description: '68m² executive suite with separate meeting salon, soaking tub, and complimentary Swiss high-tea.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 68, totalUnits: 6, basePricePerNight: 64000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Separate Meeting Salon', 'Pool View Balcony', 'Free Airport Shuttle', 'Jacuzzi Bath'], hasTub: true, hasDoubleVanity: true },
      { name: 'Royal Airport Penthouse', code: 'RSW-PNT-S', category: 'PENTHOUSE', viewType: 'CITY_VIEW', outdoorSpace: 'TERRACE', description: '135m² top-floor diplomatic penthouse with two bedrooms, private dining lounge, and 24-hour concierge.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 135, totalUnits: 2, basePricePerNight: 110000, mealPlan: 'HALF_BOARD', amenities: ['2 Bedrooms', 'Private Terrace', '24h Concierge', 'Free Chauffeur Shuttle'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  // =========================================================================
  // PAKISTAN EXPANSION — 8 ICONIC REAL HOTELS (ISLAMABAD, KARACHI, MURREE, SWAT, MULTAN)
  // =========================================================================
  {
    hotelName: 'Serena Hotels Pakistan (Islamabad)',
    hotelSlug: 'islamabad-serena-group',
    adminFullName: 'Aziz Boolani',
    adminEmail: 'admin@islamabadserena.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 51 111 133 133',
    propertyName: 'Islamabad Serena Hotel',
    propertySlug: 'islamabad-serena-hotel',
    propertyType: 'RESORT',
    starRating: 5,
    averageRating: 4.94,
    reviewCount: 342,
    isFeaturedOnHome: true,
    featuredPriority: 7,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Pakistan’s most prestigious 5-star member of Leading Hotels of the World, set across 14 acres of terraced Mughal gardens between the Margalla Hills and Rawal Lake in Sector G-5/1. Renowned for Islamic architectural craft, Maisha Spa, Al-Maghreb & Zamana dining, and diplomatic-grade security.',
    address: {
      street: 'Khayaban-e-Suhrwardy, Opposite Convention Centre, G-5/1',
      city: 'Islamabad',
      state: 'Islamabad Capital Territory',
      country: 'Pakistan',
      postalCode: '44000',
      coordinates: { lat: 33.7138, lng: 73.1011 },
      formattedAddress: 'Khayaban-e-Suhrwardy, Sector G-5/1, Islamabad 44000, Pakistan',
    },
    neighborhood: 'Diplomatic Enclave / G-5/1',
    nearbyLandmarks: ['Pak-China Friendship & Convention Centre (2 min)', 'Diplomatic Enclave (3 min)', 'Rawal Lake (5 min)', 'Faisal Mosque (15 min)'],
    diningVenues: [
      'Zamana (All-Day International & Pakistani Terrace Buffet)',
      'Al-Maghreb (Lebanese & Moroccan Fine Dining)',
      'Wild Rice (Pan-Asian & Thai Cuisine)',
      'Dawat (Royal Pakistani Specialties)',
      'Rakaposhi Cafe & Bakery',
    ],
    poolAndWellness: 'Heated outdoor resort swimming pool, award-winning Maisha Spa & Health Club, squash courts, sauna, and steam.',
    airportShuttleInfo: 'Chauffeured luxury sedan from Islamabad International Airport (35 min) for PKR 8,500 one-way (complimentary for Suites).',
    parkingInfo: 'Complimentary high-security valet & landscaped parking.',
    laundryInfo: 'Full express dry cleaning & bespoke garment care.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00; Serena Executive Club offers 15:00 late check-out.',
    coupleAndIdPolicy: 'Original CNIC or Diplomatic/Foreign Passport required for all guests.',
    coverImage: PHOTO.heritageArch,
    gallery: [PHOTO.heritageArch, PHOTO.luxPool, PHOTO.suite1, PHOTO.spa, PHOTO.dining],
    amenities: ['14-Acre Terraced Mughal Gardens', 'Maisha Spa & Health Club', 'Heated Outdoor Pool', '5 Award-Winning Restaurants', 'Diplomatic-Grade Security', 'Valet Parking', 'Squash Courts', 'High-Speed Fiber Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 48 hours before arrival.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not permitted; certified service animals allowed with 72h notice.' },
    smokingPolicy: { allowed: false, notes: 'Smoke-free guestrooms; outdoor garden courtyards permit smoking.' },
    childPolicy: 'Children under 6 stay and dine breakfast free.',
    customRules: [
      { title: 'Diplomatic Security Screening', content: 'All vehicles and luggage undergo multi-tier security screening at the main entrance.' },
    ],
    promoCode: { code: 'SERENA10', description: '10% Off Islamabad Serena Stays', discountType: 'PERCENTAGE', discountValue: 10, maxDiscountAmount: 25000, minNights: 2 },
    rooms: [
      { name: 'Deluxe King Room', code: 'ISB-SER-DK', category: 'DELUXE', viewType: 'GARDEN_VIEW', outdoorSpace: 'NONE', description: '38m² artisanal Pakistani-crafted room overlooking terraced gardens with luxury bath and Zamana breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 38, totalUnits: 20, basePricePerNight: 48000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Garden View', 'Artisanal Decor', 'Maisha Spa Access', 'High-Speed Wi-Fi', 'Minibar'], hasTub: true },
      { name: 'Premier Margalla View', code: 'ISB-SER-PM', category: 'EXECUTIVE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '46m² executive room with private balcony framing the Margalla Hills and Serena Club Lounge privileges.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 46, totalUnits: 12, basePricePerNight: 62000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Margalla Hills Balcony', 'Club Lounge Access', 'Evening Canapés', 'Espresso Bar'], hasTub: true, hasDoubleVanity: true },
      { name: 'Executive Club Suite', code: 'ISB-SER-ES', category: 'SUITE', viewType: 'GARDEN_VIEW', outdoorSpace: 'BALCONY', description: '76m² diplomatic suite with separate reception lounge, carved walnut woodwork, and complimentary airport chauffeur.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 76, totalUnits: 6, basePricePerNight: 95000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Free Airport Chauffeur', 'Reception Salon', 'Club Lounge', 'Marble Spa Bath'], hasTub: true, hasDoubleVanity: true },
      { name: 'Royal Mughal Suite', code: 'ISB-SER-RS', category: 'PENTHOUSE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'TERRACE', description: '165m² palatial suite with private terrace, dining room for 8, Jacuzzi, and 24-hour dedicated butler.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 165, totalUnits: 2, basePricePerNight: 190000, mealPlan: 'HALF_BOARD', amenities: ['24h Private Butler', 'Private Terrace', 'Dining for 8', 'Airport Chauffeur'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Islamabad Marriott Hotel Group',
    hotelSlug: 'islamabad-marriott-group',
    adminFullName: 'Sadruddin Hashwani',
    adminEmail: 'admin@islamabadmarriott.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 51 111 223 344',
    propertyName: 'Islamabad Marriott Hotel',
    propertySlug: 'islamabad-marriott-hotel',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.85,
    reviewCount: 298,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Iconic 5-star luxury hotel nestled at the foothills of the Margalla Hills on Agha Khan Road, F-5/1. Celebrated for Nadia Coffee Shop, Royal Elephant Thai, Jason’s Steak House, indoor & outdoor pools, and executive diplomacy hospitality.',
    address: {
      street: 'Agha Khan Road, Shalimar 5, F-5/1',
      city: 'Islamabad',
      state: 'Islamabad Capital Territory',
      country: 'Pakistan',
      postalCode: '44000',
      coordinates: { lat: 33.7327, lng: 73.0882 },
      formattedAddress: 'Agha Khan Road, Shalimar 5, Sector F-5/1, Islamabad 44000, Pakistan',
    },
    neighborhood: 'F-5/1 / Margalla Foothills',
    nearbyLandmarks: ['Trail 3 & Trail 5 Margalla Hiking (4 min)', 'Super Market F-6 (4 min)', 'Parliament & Red Zone (5 min)', 'Faisal Mosque (12 min)'],
    diningVenues: [
      'Nadia Coffee Shop (24-Hour International Buffet & A La Carte)',
      'Royal Elephant (Authentic Thai Fine Dining)',
      'Jason’s Steak House (Prime Cuts & Grill)',
      'Dumpukht (Mughlai Royal Dining)',
      'Dynasty (Szechuan & Cantonese)',
    ],
    poolAndWellness: 'Indoor heated swimming pool, outdoor pool, full fitness club, sauna, steam, Jacuzzi, and spa.',
    airportShuttleInfo: '24/7 armored/luxury airport transfer from Islamabad International Airport for PKR 7,500 one-way.',
    parkingInfo: 'Complimentary secured guest parking & valet.',
    laundryInfo: 'Express same-day dry cleaning and pressing.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adult guests.',
    coverImage: PHOTO.luxExterior,
    gallery: [PHOTO.luxExterior, PHOTO.kingRoom1, PHOTO.suite2, PHOTO.luxPool, PHOTO.dining],
    amenities: ['Margalla Foothills Views', 'Indoor & Outdoor Pools', '5 Specialty Restaurants', 'Executive Lounge', 'Health Club & Spa', '24/7 Security', 'Valet Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 48 hours before arrival.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets not permitted; service dogs welcome with notice.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms; outdoor patio smoking zones provided.' },
    childPolicy: 'Children under 6 stay free in existing bedding.',
    customRules: [
      { title: 'Security Protocol', content: 'Strict ID verification at perimeter security gate and hotel reception.' },
    ],
    rooms: [
      { name: 'Deluxe King Room', code: 'IMB-DLX-K', category: 'DELUXE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'NONE', description: '36m² plush Marriott bedding room facing Margalla Hills or city gardens with Nadia breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 36, totalUnits: 18, basePricePerNight: 44000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Margalla View', 'Marriott Revive Bedding', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar'], hasTub: true },
      { name: 'Executive Floor King', code: 'IMB-EXC-K', category: 'EXECUTIVE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'NONE', description: '44m² upper executive floor with Executive Lounge breakfast, afternoon tea, and evening hors d’oeuvres.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 10, basePricePerNight: 58000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Executive Lounge Access', 'Express Check-In', 'Espresso Maker', 'Free Pressing'], hasTub: true },
      { name: 'Diplomatic Junior Suite', code: 'IMB-JNR-S', category: 'SUITE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '68m² corner suite with living salon, dining table, balcony, and VIP airport transfer.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 68, totalUnits: 5, basePricePerNight: 88000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Private Balcony', 'Free Airport Transfer', 'Executive Lounge', 'Marble Bath'], hasTub: true, hasDoubleVanity: true },
      { name: 'Margalla Executive Suite', code: 'IMB-MRG-S', category: 'PENTHOUSE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'TERRACE', description: '125m² flagship executive suite with formal dining, private study, Jacuzzi, and butler.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 125, totalUnits: 2, basePricePerNight: 145000, mealPlan: 'HALF_BOARD', amenities: ['2 Bedrooms', 'Private Study', 'Jacuzzi', 'Butler Service'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Mövenpick Centaurus Islamabad',
    hotelSlug: 'movenpick-centaurus-islamabad-group',
    adminFullName: 'Zafar Iqbal',
    adminEmail: 'admin@movenpickislamabad.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 51 848 5000',
    propertyName: 'Mövenpick Hotel Centaurus Islamabad',
    propertySlug: 'movenpick-centaurus-islamabad',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.88,
    reviewCount: 192,
    checkInTime: '15:00',
    checkOutTime: '12:00',
    description:
      'Swiss 5-star landmark tower beside Centaurus Mall on Jinnah Avenue (Sector F-8/4). Features Mövenpick’s signature daily Chocolate Hour, panoramic Margalla & Faisal Mosque skyline views, indoor heated pool, and direct upscale mall convenience.',
    address: {
      street: 'Tower C, 4 Jinnah Avenue, Sector F-8/4 (Beside Centaurus Mall)',
      city: 'Islamabad',
      state: 'Islamabad Capital Territory',
      country: 'Pakistan',
      postalCode: '44000',
      coordinates: { lat: 33.7077, lng: 73.0498 },
      formattedAddress: 'Tower C, 4 Jinnah Avenue, Sector F-8/4, Islamabad 44000, Pakistan',
    },
    neighborhood: 'F-8/4 / Jinnah Avenue & Centaurus Mall',
    nearbyLandmarks: ['Centaurus Mall (1 min walk)', 'Faisal Mosque (7 min)', 'Blue Area Business District (3 min)', 'PIMS Hospital (3 min)'],
    diningVenues: [
      'Emporio (Swiss & International All-Day Dining + Daily Complimentary Chocolate Hour 16:00–17:00)',
      'Taus (Fine Pakistani Heritage Grill)',
      'Sky Cafe (Panoramic Jinnah Avenue Views)',
    ],
    poolAndWellness: 'Heated indoor swimming pool, TechnoGym fitness center, steam room, sauna, and Swiss wellness spa.',
    airportShuttleInfo: 'Airport transfer from Islamabad International Airport (30 min) PKR 6,500 one-way.',
    parkingInfo: 'Complimentary covered tower valet parking.',
    laundryInfo: 'Express same-day dry cleaning and pressing.',
    earlyCheckInLateOut: 'Accor/Mövenpick standard 15:00 check-in / 12:00 check-out.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for every adult guest.',
    coverImage: PHOTO.modernTower,
    gallery: [PHOTO.modernTower, PHOTO.kingRoom2, PHOTO.suite1, PHOTO.rooftopPool, PHOTO.dining],
    amenities: ['Adjacent to Centaurus Mall', 'Daily Swiss Chocolate Hour', 'Heated Indoor Pool', 'Panoramic Faisal Mosque Views', 'Swiss Wellness Spa', 'Valet Parking', 'High-Speed Fiber Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours prior to check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets not allowed.' },
    smokingPolicy: { allowed: false, notes: '100% smoke-free hotel tower.' },
    childPolicy: 'Children under 12 stay free with parents and receive complimentary Mövenpick ice cream.',
    customRules: [
      { title: 'Mövenpick Chocolate Hour', content: 'Complimentary artisanal Swiss chocolate fountain and pastries served daily in the lobby from 4:00 PM to 5:00 PM.' },
    ],
    rooms: [
      { name: 'Classic King Room', code: 'MPI-CLS-K', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '34m² contemporary Swiss-styled room with floor-to-ceiling windows and gourmet breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 34, totalUnits: 18, basePricePerNight: 39000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Daily Chocolate Hour', 'High-Speed Wi-Fi', 'Smart TV', 'Rain Shower', 'Coffee/Tea Bar'] },
      { name: 'Deluxe Centaurus View', code: 'MPI-DLX-V', category: 'DELUXE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'NONE', description: '42m² high-floor deluxe room looking out toward Margalla Hills and Faisal Mosque.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 42, totalUnits: 12, basePricePerNight: 47000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Faisal Mosque Skyline View', 'Nespresso', 'Bathtub & Shower', 'High-Speed Wi-Fi'], hasTub: true },
      { name: 'Junior Harmony Suite', code: 'MPI-HRM-S', category: 'SUITE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'NONE', description: '64m² open-plan luxury suite with lounge salon, Swiss hospitality welcome tray, and soaking tub.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 64, totalUnits: 6, basePricePerNight: 72000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Separate Lounge', 'Soaking Tub', 'Executive Check-In', 'Nespresso Bar'], hasTub: true, hasDoubleVanity: true },
      { name: 'Presidential King Suite', code: 'MPI-PRS-S', category: 'PENTHOUSE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'TERRACE', description: '140m² panoramic sky penthouse with dining hall, study, Jacuzzi, and complimentary airport limousine.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 140, totalUnits: 2, basePricePerNight: 155000, mealPlan: 'HALF_BOARD', amenities: ['Panoramic Sky Views', 'Airport Limousine', 'Jacuzzi', 'Butler Service'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Mövenpick Hotel Karachi',
    hotelSlug: 'movenpick-karachi-group',
    adminFullName: 'Mirza Mansoor Ahmad',
    adminEmail: 'admin@movenpickkarachi.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 21 3563 3333',
    propertyName: 'Mövenpick Hotel Karachi',
    propertySlug: 'movenpick-hotel-karachi',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.77,
    reviewCount: 264,
    checkInTime: '15:00',
    checkOutTime: '12:00',
    description:
      'Flagship 5-star Swiss hospitality hotel on Club Road in Karachi’s prestigious Civil Lines district. Features Al-Bustan international buffet, Kabab-Ji Lebanese grill, La Mamma Italian dining, outdoor resort pool, and rapid access to Clifton, Saddar, and corporate headquarters.',
    address: {
      street: 'Club Road, Civil Lines, Saddar Town',
      city: 'Karachi',
      state: 'Sindh',
      country: 'Pakistan',
      postalCode: '75530',
      coordinates: { lat: 24.8479, lng: 67.0267 },
      formattedAddress: 'Club Road, Civil Lines, Karachi 75530, Pakistan',
    },
    neighborhood: 'Club Road / Civil Lines',
    nearbyLandmarks: ['Frere Hall (3 min)', 'Clifton & Dolmen Mall (12 min)', 'I.I. Chundrigar Financial District (10 min)', 'Jinnah International Airport (28 min)'],
    diningVenues: [
      'Al-Bustan (All-Day International Buffet — Breakfast 06:30–10:30)',
      'Kabab-Ji (Authentic Lebanese Mezze & Charcoal Grill)',
      'La Mamma (Wood-Fired Italian Cuisine)',
      'The Pakistani (Royal Regional Dishes)',
      'Fanoos Lounge (24-Hour Swiss Coffee & Chocolate Hour)',
    ],
    poolAndWellness: 'Large outdoor swimming pool surrounded by tropical palms (07:00–21:00), modern gym, sauna, steam, and tennis court.',
    airportShuttleInfo: '24/7 Jinnah International Airport pickup PKR 5,000 one-way (free for Executive Lounge & Suites).',
    parkingInfo: 'Complimentary secured valet and self-parking.',
    laundryInfo: 'Full express dry cleaning and pressing.',
    earlyCheckInLateOut: 'Standard 15:00 check-in / 12:00 check-out.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adults.',
    coverImage: PHOTO.luxPool,
    gallery: [PHOTO.luxPool, PHOTO.luxLobby, PHOTO.kingRoom1, PHOTO.suite2, PHOTO.dining],
    amenities: ['5 Fine Restaurants (Kabab-Ji, La Mamma)', 'Outdoor Tropical Pool', 'Daily Chocolate Hour', 'Executive Lounge', 'Health Club & Tennis', 'Airport Shuttle', 'Valet Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours prior to check-in.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets not allowed.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms; outdoor poolside zones allow smoking.' },
    childPolicy: 'Children under 12 stay free with parents.',
    customRules: [
      { title: 'Karachi Business District Access', content: 'Morning corporate shuttle to I.I. Chundrigar Road available upon booking.' },
    ],
    rooms: [
      { name: 'Classic King Room', code: 'MPK-CLS-K', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '32m² timeless Mövenpick king room with crisp cotton linens and Al-Bustan breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 32, totalUnits: 20, basePricePerNight: 34000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Daily Chocolate Hour', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar', 'Work Desk'] },
      { name: 'Superior Pool View Queen', code: 'MPK-SUP-Q', category: 'DELUXE', viewType: 'POOL_VIEW', outdoorSpace: 'NONE', description: '36m² tropical pool-facing guestroom with ergonomic workstation and bathtub.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 Queen Bed', primaryBed: 'Queen', bedCount: 1, roomSizeSqm: 36, totalUnits: 14, basePricePerNight: 39000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Pool View', 'Bathtub', 'High-Speed Wi-Fi', 'Coffee/Tea Maker'], hasTub: true },
      { name: 'Executive Lounge King', code: 'MPK-EXC-K', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '44m² upper-floor executive room with Executive Lounge access, complimentary airport transfer, and evening bites.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 10, basePricePerNight: 52000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Executive Lounge', 'Free Airport Transfer', 'Espresso Bar', 'Late Check-Out 14:00'], hasTub: true },
      { name: 'One-Bedroom Royal Suite', code: 'MPK-RYL-S', category: 'SUITE', viewType: 'SEA_VIEW', outdoorSpace: 'BALCONY', description: '85m² high-floor luxury suite with dining salon, master bedroom, guest bath, and panoramic city-to-coast vistas.', maxOccupancy: { adults: 3, children: 2 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 85, totalUnits: 4, basePricePerNight: 92000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['High-Floor Horizon View', 'Executive Lounge', 'Free Airport Transfer', 'Marble Jacuzzi'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Avari Towers Karachi Group',
    hotelSlug: 'avari-towers-karachi-group',
    adminFullName: 'Dinshaw Avari',
    adminEmail: 'admin@avaritowers.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 21 111 282 747',
    propertyName: 'Avari Towers Karachi',
    propertySlug: 'avari-towers-karachi',
    propertyType: 'HOTEL',
    starRating: 5,
    averageRating: 4.81,
    reviewCount: 251,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Iconic 17-storey 5-star landmark tower on Fatima Jinnah Road in central Karachi. Known for Fujiyama Japanese Teppanyaki, Asia Live interactive buffet, Sky BBQ terrace, outdoor resort pool, and panoramic views of Karachi’s skyline.',
    address: {
      street: '247 Fatima Jinnah Road, Civil Lines',
      city: 'Karachi',
      state: 'Sindh',
      country: 'Pakistan',
      postalCode: '75530',
      coordinates: { lat: 24.8529, lng: 67.0324 },
      formattedAddress: '247 Fatima Jinnah Road, Civil Lines, Karachi 75530, Pakistan',
    },
    neighborhood: 'Fatima Jinnah Road / Civil Lines',
    nearbyLandmarks: ['Frere Hall (4 min)', 'Saddar Heritage District (5 min)', 'Clifton Sea View (14 min)', 'Jinnah International Airport (25 min)'],
    diningVenues: [
      'Asia Live (Interactive Pan-Asian, Continental & Pakistani Buffet)',
      'Fujiyama (Signature Japanese Teppanyaki)',
      'Sky BBQ (Poolside Grill)',
      'Avari Bakery & Cafe',
    ],
    poolAndWellness: 'Outdoor swimming pool (07:00–21:00), full health club, sauna, steam, and massage spa.',
    airportShuttleInfo: 'Airport pickup PKR 4,800 one-way (complimentary for Executive Club & Suites).',
    parkingInfo: 'Complimentary valet parking.',
    laundryInfo: 'Express same-day dry cleaning and pressing.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adult guests.',
    coverImage: PHOTO.modernTower,
    gallery: [PHOTO.modernTower, PHOTO.luxPool, PHOTO.kingRoom2, PHOTO.suite1, PHOTO.dining],
    amenities: ['17-Storey Skyline Tower', 'Fujiyama & Asia Live Dining', 'Outdoor Swimming Pool', 'Avari Business Club', 'Health Club & Spa', 'Valet Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 48 hours before arrival.',
    cancellationDeadlineHours: 48,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets not allowed.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms.' },
    childPolicy: 'Children under 6 stay and eat breakfast free.',
    customRules: [
      { title: 'Towers Club Dress Code', content: 'Smart casual attire requested in the Executive Club Lounge after 18:00.' },
    ],
    rooms: [
      { name: 'Superior King Room', code: 'ATK-SUP-K', category: 'STANDARD', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '33m² bright tower room with skyline outlook, luxury bedding, and Asia Live breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 33, totalUnits: 18, basePricePerNight: 33000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Skyline View', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar', 'Safe'] },
      { name: 'Towers Executive Club', code: 'ATK-EXC-K', category: 'EXECUTIVE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '42m² top-floor club room with complimentary airport transfer, Club Lounge high-tea, and late 15:00 check-out.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 42, totalUnits: 10, basePricePerNight: 46000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Executive Lounge', 'Free Airport Transfer', 'Late Check-Out 15:00', 'Bathtub'], hasTub: true },
      { name: 'Deluxe Sea-Breeze Suite', code: 'ATK-DLX-S', category: 'SUITE', viewType: 'SEA_VIEW', outdoorSpace: 'BALCONY', description: '74m² high-floor corner suite capturing Arabian Sea breezes with spacious parlor and marble bath.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 74, totalUnits: 5, basePricePerNight: 82000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Distant Sea & City View', 'Separate Parlor', 'Club Lounge', 'Free Airport Transfer'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Pearl-Continental Bhurban Resorts',
    hotelSlug: 'pc-bhurban-group',
    adminFullName: 'Sohail Abbasi',
    adminEmail: 'admin@pcbhurban.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 51 335 5700',
    propertyName: 'Pearl-Continental Hotel Bhurban (Murree Hills)',
    propertySlug: 'pearl-continental-bhurban',
    propertyType: 'RESORT',
    starRating: 5,
    averageRating: 4.92,
    reviewCount: 312,
    isFeaturedOnHome: true,
    featuredPriority: 8,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Pakistan’s crown-jewel 5-star alpine hill resort perched at 6,400 feet in the pine forests of Bhurban overlooking the Kashmir Valley. Features a 9-hole mountain golf course, heated outdoor pool, horse riding, pine forest trails, bonfire nights, and private valley-view balconies.',
    address: {
      street: 'Murree Hills, P.O. Box 29, Bhurban',
      city: 'Murree',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '47150',
      coordinates: { lat: 33.9553, lng: 73.4526 },
      formattedAddress: 'Murree Hills, P.O. Box 29, Bhurban, Murree 47150, Pakistan',
    },
    neighborhood: 'Bhurban Pine Forest / Murree Hills',
    nearbyLandmarks: ['Bhurban 9-Hole Golf Course (On-Site)', 'Murree Mall Road (20 min)', 'Patriata Chairlift (25 min)', 'Islamabad (90 min scenic drive)'],
    diningVenues: [
      'Nadia Restaurant (Panoramic Kashmir Valley Buffet)',
      'Chinar Terrace (Open-Air Mountain BBQ & Bonfire)',
      'Valley Lounge (Kashmiri Pink Tea & Fresh Pastries)',
    ],
    poolAndWellness: 'Heated mountain swimming pool overlooking pine cliffs, 9-hole golf course, horse riding, kids play park, gym, and mountain spa.',
    airportShuttleInfo: 'Chauffeured 4x4 / sedan transfer from Islamabad Airport or Islamabad city for PKR 14,000 one-way.',
    parkingInfo: 'Complimentary guarded resort parking.',
    laundryInfo: 'Full resort laundry and pressing service.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all adults. Ideal family & honeymoon sanctuary.',
    coverImage: PHOTO.pineLodge,
    gallery: [PHOTO.pineLodge, PHOTO.mountainResort, PHOTO.suite1, PHOTO.luxPool, PHOTO.dining],
    amenities: ['Kashmir Valley Views', '9-Hole Mountain Golf Course', 'Heated Outdoor Pool', 'Pine Forest Hiking & Horse Riding', 'Pet-Friendly Garden Wing', 'Bonfire Nights', 'Kids Play Park', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 72 hours before check-in due to peak hill-resort demand.',
    cancellationDeadlineHours: 72,
    petPolicy: { allowed: true, fee: 4000, notes: 'Small dogs permitted in ground-floor Forest View garden rooms with PKR 4,000 cleaning fee and leash requirement on trails.' },
    smokingPolicy: { allowed: true, notes: 'Smoking permitted on private valley balconies and open-air Chinar Terrace.' },
    childPolicy: 'Children under 8 stay free with complimentary kids club access.',
    customRules: [
      { title: 'Winter Mountain Driving', content: 'During December–February snowfall, hotel offers complimentary snow-chain assistance at the lower gate.' },
    ],
    promoCode: { code: 'HILLS15', description: '15% Off Bhurban Midweek Escapes', discountType: 'PERCENTAGE', discountValue: 15, maxDiscountAmount: 20000, minNights: 2 },
    weekendPremiumPct: 18,
    rooms: [
      { name: 'Standard Forest View King', code: 'PCB-FOR-K', category: 'STANDARD', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '36m² cozy pine-forest room with private balcony, central heating, and Nadia breakfast buffet.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 36, totalUnits: 18, basePricePerNight: 42000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Forest Balcony', 'Central Heating', 'Pet-Friendly Ground Floor', 'High-Speed Wi-Fi', 'Smart TV'], hasTub: true },
      { name: 'Deluxe Kashmir Valley Balcony', code: 'PCB-VAL-K', category: 'DELUXE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '44m² sweeping Kashmir Valley view room with wide sunset balcony, fireplace ambiance, and marble tub.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 14, basePricePerNight: 54000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Kashmir Valley Panorama', 'Wide Sunset Balcony', 'Central Heating', 'Marble Tub', 'Minibar'], hasTub: true },
      { name: 'Family Duplex Suite', code: 'PCB-DUP-S', category: 'SUITE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '82m² two-level timber-accented family duplex sleeping up to 5 with upstairs loft bedroom and valley deck.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 82, totalUnits: 6, basePricePerNight: 86000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['2-Level Duplex', 'Valley Deck', '2 Bathrooms', 'Fireplace Lounge'], hasTub: true, hasDoubleVanity: true },
      { name: 'Royal Valley Suite', code: 'PCB-RYL-S', category: 'PENTHOUSE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'TERRACE', description: '145m² premier mountain residence with wrap-around panoramic Kashmir terrace, dining room, and 24h butler.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '2 King Beds', primaryBed: 'King', bedCount: 2, roomSizeSqm: 145, totalUnits: 2, basePricePerNight: 148000, mealPlan: 'HALF_BOARD', amenities: ['Wrap-Around Valley Terrace', '24h Butler', 'Jacuzzi Tub', 'Complimentary Golf Round'], hasTub: true, hasDoubleVanity: true },
    ],
  },

  {
    hotelName: 'Pearl-Continental Malam Jabba Resort',
    hotelSlug: 'pc-malam-jabba-group',
    adminFullName: 'Fawad Khan Swati',
    adminEmail: 'admin@pcmalamjabba.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 946 710 001',
    propertyName: 'Pearl-Continental Hotel Malam Jabba (Swat Valley)',
    propertySlug: 'pearl-continental-malam-jabba',
    propertyType: 'RESORT',
    starRating: 5,
    averageRating: 4.89,
    reviewCount: 164,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'High-altitude 5-star ski & mountain resort sitting at 9,200 feet in the Hindu Kush peaks of Malam Jabba, Swat Valley. Direct ski-in/ski-out chairlift and zipline access, heated luxury rooms, bonfire evenings, and breathtaking snow-capped alpine views.',
    address: {
      street: 'Malam Jabba Ski Resort, Swat Valley',
      city: 'Swat',
      state: 'Khyber Pakhtunkhwa',
      country: 'Pakistan',
      postalCode: '19200',
      coordinates: { lat: 34.7999, lng: 72.5722 },
      formattedAddress: 'Malam Jabba Ski Resort, Swat Valley, Khyber Pakhtunkhwa, Pakistan',
    },
    neighborhood: 'Malam Jabba Ski Summit / Swat Valley',
    nearbyLandmarks: ['Malam Jabba Ski Slopes & Chairlift (On-Site)', 'Malam Jabba Zipline (2 min walk)', 'Mingora City (55 min)', 'Swat Museum (60 min)'],
    diningVenues: [
      'Summit All-Day Restaurant (Warm Swati Trout, Chapli Kabab & International Buffet)',
      'Alpine Hearth Coffee Lounge (Hot Chocolate, Kahwa & Bonfire Snacks)',
    ],
    poolAndWellness: 'Ski equipment rental desk, guided snow treks, bonfire lounge, fitness center, and sauna.',
    airportShuttleInfo: '4x4 transfer from Saidu Sharif or Islamabad arranged upon 48h advance request.',
    parkingInfo: 'Complimentary gated alpine resort parking.',
    laundryInfo: 'Resort laundry and winter-gear drying service available.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00.',
    coupleAndIdPolicy: 'Original CNIC or Passport required for all guests.',
    coverImage: PHOTO.mountainResort,
    gallery: [PHOTO.mountainResort, PHOTO.pineLodge, PHOTO.kingRoom2, PHOTO.suite1],
    amenities: ['9,200 ft Ski Resort Access', 'Chairlift & Zipline On-Site', 'Central Heating', 'Swati Trout & Alpine Dining', 'Bonfire Nights', 'Sauna & Fitness', 'Free Resort Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 72 hours before check-in.',
    cancellationDeadlineHours: 72,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets not permitted in alpine resort.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms; outdoor ski deck allows smoking.' },
    childPolicy: 'Children under 6 stay free in parents’ room.',
    customRules: [
      { title: 'Altitude & Weather Advisory', content: 'Warm layers recommended year-round; snow tires/chains advised from December through March.' },
    ],
    weekendPremiumPct: 15,
    rooms: [
      { name: 'Mountain View Deluxe King', code: 'MJ-DLX-K', category: 'DELUXE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '34m² heated alpine room with dramatic Hindu Kush ridge balcony and hearty mountain breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 34, totalUnits: 14, basePricePerNight: 32000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Mountain Balcony', 'Central Heating', 'High-Speed Wi-Fi', 'Smart TV', 'Kahwa & Tea Tray'] },
      { name: 'Ski-Slope Balcony Executive', code: 'MJ-SKI-E', category: 'EXECUTIVE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'BALCONY', description: '44m² front-row ski-slope view suite with complimentary chairlift pass for two and hot cocoa service.', maxOccupancy: { adults: 2, children: 2 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 44, totalUnits: 10, basePricePerNight: 44000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Ski-Slope Panorama', 'Free Chairlift Pass (2)', 'Heated Floors', 'Soaking Tub'], hasTub: true },
      { name: 'Alpine Family Suite', code: 'MJ-FAM-S', category: 'SUITE', viewType: 'MOUNTAIN_VIEW', outdoorSpace: 'TERRACE', description: '74m² cozy timber family suite with two sleeping areas, fireplace lounge, and panoramic snow-peak terrace.', maxOccupancy: { adults: 4, children: 2 }, bedConfig: '1 King Bed + 2 Twin Beds', primaryBed: 'King', bedCount: 3, roomSizeSqm: 74, totalUnits: 5, basePricePerNight: 68000, mealPlan: 'HALF_BOARD', amenities: ['Fireplace Lounge', '2 Sleeping Areas', 'Half-Board Dining', 'Panoramic Terrace'], hasTub: true },
    ],
  },

  {
    hotelName: 'Ramada by Wyndham Multan',
    hotelSlug: 'ramada-multan-group',
    adminFullName: 'Syed Ali Gilani',
    adminEmail: 'admin@ramadamultan.com',
    adminPassword: 'Hotel123!',
    contactPhone: '+92 61 454 0877',
    propertyName: 'Ramada by Wyndham Multan',
    propertySlug: 'ramada-by-wyndham-multan',
    propertyType: 'HOTEL',
    starRating: 4,
    averageRating: 4.75,
    reviewCount: 158,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    description:
      'Southern Punjab’s leading international 4-star hotel on prestigious Abdali Road in Multan. Offers Wyndham-standard rooms, a serene outdoor pool, fine Multani & continental buffet dining, spa facilities, and quick access to Multan International Airport and historic Sufi shrines.',
    address: {
      street: '67-A Abdali Road',
      city: 'Multan',
      state: 'Punjab',
      country: 'Pakistan',
      postalCode: '60000',
      coordinates: { lat: 30.1978, lng: 71.4545 },
      formattedAddress: '67-A Abdali Road, Multan 60000, Pakistan',
    },
    neighborhood: 'Abdali Road / Central Multan',
    nearbyLandmarks: ['Multan International Airport (12 min)', 'Shrine of Shah Rukn-e-Alam (10 min)', 'Multan Cantt & Mall of Multan (7 min)', 'Hussain Agahi Bazaar (9 min)'],
    diningVenues: [
      'The Orchard (Multani Specialties, Sohan Halwa & International Buffet — 06:30 to 23:30)',
      'Poolside Grill & Lounge (18:00 to 23:30)',
    ],
    poolAndWellness: 'Outdoor swimming pool (07:00–21:00), modern gym, sauna, and steam room.',
    airportShuttleInfo: 'Complimentary airport shuttle from Multan International Airport (12 min) for all Executive & Suite bookings; PKR 2,500 otherwise.',
    parkingInfo: 'Complimentary secured valet parking.',
    laundryInfo: 'Same-day laundry and pressing.',
    earlyCheckInLateOut: 'Check-in 14:00, check-out 12:00.',
    coupleAndIdPolicy: 'Original CNIC or Passport mandatory for all adult guests.',
    coverImage: PHOTO.businessRoom,
    gallery: [PHOTO.businessRoom, PHOTO.luxPool, PHOTO.kingRoom1, PHOTO.dining],
    amenities: ['Abdali Road Prime Location', 'Outdoor Swimming Pool', 'Wyndham Standards', 'The Orchard Buffet', 'Fitness & Sauna', 'Airport Shuttle', 'Free Valet Parking', 'High-Speed Wi-Fi'],
    cancellationPolicy: 'Free cancellation up to 24 hours before arrival.',
    cancellationDeadlineHours: 24,
    petPolicy: { allowed: false, fee: 0, notes: 'Pets are not allowed.' },
    smokingPolicy: { allowed: false, notes: 'Non-smoking rooms; poolside outdoor smoking zone available.' },
    childPolicy: 'Children under 7 stay free with parents.',
    customRules: [
      { title: 'Multan Heritage Tours', content: 'Front desk arranges guided half-day Sufi shrine & blue-pottery artisan tours.' },
    ],
    rooms: [
      { name: 'Deluxe King Room', code: 'RML-DLX-K', category: 'DELUXE', viewType: 'CITY_VIEW', outdoorSpace: 'NONE', description: '30m² modern Wyndham king room with blackout drapes, work desk, and complimentary buffet breakfast.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 30, totalUnits: 16, basePricePerNight: 19500, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Complimentary Breakfast', 'High-Speed Wi-Fi', 'Smart TV', 'Minibar', 'Safe'] },
      { name: 'Executive Corporate King', code: 'RML-EXC-K', category: 'EXECUTIVE', viewType: 'POOL_VIEW', outdoorSpace: 'NONE', description: '38m² pool-facing executive room with complimentary Multan Airport pickup, espresso bar, and pressing.', maxOccupancy: { adults: 2, children: 1 }, bedConfig: '1 King Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 38, totalUnits: 10, basePricePerNight: 26000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Free Airport Shuttle', 'Pool View', 'Espresso Machine', 'Free Pressing'], hasTub: true },
      { name: 'Multan Business Suite', code: 'RML-BUS-S', category: 'SUITE', viewType: 'CITY_VIEW', outdoorSpace: 'BALCONY', description: '62m² suite with separate corporate reception lounge, marble bathtub, and complimentary Multani welcome treats.', maxOccupancy: { adults: 3, children: 1 }, bedConfig: '1 King Bed + Sofa Bed', primaryBed: 'King', bedCount: 1, roomSizeSqm: 62, totalUnits: 4, basePricePerNight: 42000, mealPlan: 'BREAKFAST_INCLUDED', amenities: ['Separate Reception Lounge', 'Free Airport Shuttle', 'Balcony', 'Marble Tub'], hasTub: true, hasDoubleVanity: true },
    ],
  },
];

function buildPropertyKnowledgeHandbook(def: RealHotelSeed): string {
  const roomsSection = def.rooms
    .map(
      (r, idx) =>
        `${idx + 1}. ${r.name} (${r.category}, ${r.roomSizeSqm} sqm, ${r.bedConfig}): ` +
        `Base rate PKR ${r.basePricePerNight.toLocaleString()} per night (${r.mealPlan.replace(/_/g, ' ').toLowerCase()}). ` +
        `Max occupancy: ${r.maxOccupancy.adults} adults${r.maxOccupancy.children ? ` and ${r.maxOccupancy.children} children` : ''}. ` +
        `Total units: ${r.totalUnits}. Highlights: ${r.amenities.join(', ')}. ${r.description}`
    )
    .join('\n');

  const diningSection = def.diningVenues.map((d) => `- ${d}`).join('\n');
  const landmarksSection = def.nearbyLandmarks.map((l) => `- ${l}`).join('\n');
  const customRulesSection = def.customRules
    .map((r) => `- ${r.title}: ${r.content}`)
    .join('\n');

  const promoSection = def.promoCode
    ? `Active Direct Booking Promo Code: Use code ${def.promoCode.code} for ${
        def.promoCode.discountType === 'PERCENTAGE'
          ? `${def.promoCode.discountValue}% off`
          : `PKR ${def.promoCode.discountValue.toLocaleString()} off`
      }${def.promoCode.minNights ? ` (minimum ${def.promoCode.minNights} nights)` : ''}. ${def.promoCode.description}.`
    : 'Direct bookings on this platform always include best-rate guarantee and zero hidden platform fees.';

  return `# ${def.propertyName} — Official Guest Compendium, Policies & Operations Directory

## 1. Property Overview & Exact Location
Property Name: ${def.propertyName}
Brand / Operator: ${def.hotelName}
Property Type: ${def.propertyType} (${def.starRating}-Star)
Neighborhood: ${def.neighborhood}
Exact Street Address: ${def.address.formattedAddress}
City & Country: ${def.address.city}, ${def.address.state}, ${def.address.country}
Direct Contact Phone: ${def.contactPhone}
Overview: ${def.description}

### Nearby Landmarks & Distances
${landmarksSection}

## 2. Check-In, Check-Out & Identification Policies
- Standard Check-In Time: ${def.checkInTime}
- Standard Check-Out Time: ${def.checkOutTime}
- Early Check-In & Late Check-Out: ${def.earlyCheckInLateOut}
- Guest ID, CNIC & Couple Policy: ${def.coupleAndIdPolicy}
- Cancellation Policy: ${def.cancellationPolicy} (Free cancellation deadline: ${def.cancellationDeadlineHours} hours before check-in.)
- Child & Extra Bed Policy: ${def.childPolicy}

## 3. Pet Policy, Smoking Rules & House Guidelines
- Pet Policy: ${def.petPolicy.allowed ? `Pets ALLOWED (fee: PKR ${def.petPolicy.fee.toLocaleString()}). ` : 'Pets NOT allowed. '}${def.petPolicy.notes}
- Smoking Policy: ${def.smokingPolicy.allowed ? 'Designated smoking areas/balconies available. ' : 'Strictly non-smoking rooms. '}${def.smokingPolicy.notes}
${customRulesSection}

## 4. Rooms, Suites & Nightly Rates (PKR)
${roomsSection}

## 5. Dining, Restaurants & Breakfast
${diningSection}

## 6. Swimming Pool, Fitness, Spa & Key Services
- Pool & Wellness: ${def.poolAndWellness}
- Airport Transfer & Shuttle: ${def.airportShuttleInfo}
- Parking: ${def.parkingInfo}
- Laundry & Dry Cleaning: ${def.laundryInfo}
- Amenities Included: ${def.amenities.join(', ')}.

## 7. Direct Booking Offers & Taxes
- ${promoSection}
- Applicable Taxes: Standard 16% GST applies to room stays unless otherwise exempt.
- Reservations created through the Hotel Marketplace or AI Concierge start with status PENDING hotel approval and are confirmed by the front desk team.
`;
}

async function seedRealPakistanHotels() {
  console.log('\n=====================================================================');
  console.log('🏨 SEEDING 22 REAL HOTELS (14 LAHORE + 8 PAKISTAN) + RAG KNOWLEDGE');
  console.log('=====================================================================\n');

  await mongoose.connect(env.MONGO_URI);
  console.log('✅ Connected to MongoDB Atlas.');

  const superAdmin = await User.findOne({ role: 'SUPER_ADMIN' }).lean();
  if (!superAdmin) {
    throw new Error('SUPER_ADMIN not found — run base seed first.');
  }

  const today = normalizeDate(new Date());
  const validFrom = new Date(today.getTime() - 2 * 86400000);
  const validTo = new Date(today.getTime() + 365 * 86400000);

  let totalHotelsUpserted = 0;
  let totalRoomsUpserted = 0;
  let totalDocsIndexed = 0;
  const summaryRows: Array<Record<string, any>> = [];

  for (let i = 0; i < REAL_HOTELS.length; i++) {
    const def = REAL_HOTELS[i];
    console.log(`\n[${i + 1}/${REAL_HOTELS.length}] Processing ${def.propertyName} (${def.address.city})...`);

    // 1. Hotel Admin User
    let adminUser = await User.findOne({ email: def.adminEmail.toLowerCase() });
    if (!adminUser) {
      const passwordHash = await bcrypt.hash(def.adminPassword, 12);
      adminUser = await User.create({
        email: def.adminEmail.toLowerCase(),
        passwordHash,
        fullName: def.adminFullName,
        role: 'HOTEL_ADMIN',
        status: 'ACTIVE',
      });
    }

    // 2. Hotel Account
    let hotel = await HotelAccount.findOne({ slug: def.hotelSlug });
    if (!hotel) {
      hotel = await HotelAccount.create({
        name: def.hotelName,
        slug: def.hotelSlug,
        contactEmail: def.adminEmail.toLowerCase(),
        contactPhone: def.contactPhone,
        country: def.address.country,
        currency: 'PKR',
        timezone: 'Asia/Karachi',
        status: 'ACTIVE',
        primaryAdminUserId: adminUser._id,
      });
    }

    // 3. Membership
    await HotelMembership.findOneAndUpdate(
      { userId: adminUser._id, hotelAccountId: hotel._id },
      { userId: adminUser._id, hotelAccountId: hotel._id, role: 'HOTEL_ADMIN' },
      { upsert: true, new: true }
    );

    // 4. Property
    const propertyPayload = {
      hotelAccountId: hotel._id,
      name: def.propertyName,
      slug: def.propertySlug,
      description: def.description,
      propertyType: def.propertyType,
      starRating: def.starRating,
      address: def.address,
      contactEmail: def.adminEmail.toLowerCase(),
      contactPhone: def.contactPhone,
      checkInTime: def.checkInTime,
      checkOutTime: def.checkOutTime,
      coverImage: def.coverImage,
      gallery: def.gallery,
      amenities: def.amenities,
      status: 'PUBLISHED' as const,
      isFeaturedOnHome: Boolean(def.isFeaturedOnHome),
      featuredPriority: def.featuredPriority || 20,
      averageRating: def.averageRating,
      reviewCount: def.reviewCount,
      isGuestFavorite: def.averageRating >= 4.8 && def.reviewCount >= 5,
      categoryRatings: {
        cleanliness: Number(Math.min(5, def.averageRating + 0.04).toFixed(2)),
        accuracy: Number(def.averageRating.toFixed(2)),
        checkIn: Number(Math.min(5, def.averageRating + 0.05).toFixed(2)),
        communication: Number(Math.min(5, def.averageRating + 0.03).toFixed(2)),
        location: Number(Math.min(5, def.averageRating + 0.06).toFixed(2)),
        value: Number(Math.max(4.4, def.averageRating - 0.06).toFixed(2)),
      },
    };

    const property = await Property.findOneAndUpdate(
      { slug: def.propertySlug },
      { $set: propertyPayload },
      { upsert: true, new: true }
    );
    totalHotelsUpserted++;

    // 5. Policy
    await Policy.findOneAndUpdate(
      { propertyId: property._id },
      {
        $set: {
          propertyId: property._id,
          hotelAccountId: hotel._id,
          cancellationPolicy: def.cancellationPolicy,
          cancellationDeadlineHours: def.cancellationDeadlineHours,
          petPolicy: def.petPolicy,
          smokingPolicy: def.smokingPolicy,
          childPolicy: def.childPolicy,
          customRules: def.customRules,
        },
      },
      { upsert: true, new: true }
    );

    // 6. RoomTypes + 60-Day Availability + Optional Weekend RatePlan
    for (const rDef of def.rooms) {
      const roomImages = [
        rDef.category === 'PENTHOUSE'
          ? PHOTO.penthouse
          : rDef.category === 'SUITE'
          ? PHOTO.suite1
          : rDef.primaryBed === 'Twin'
          ? PHOTO.twinRoom
          : PHOTO.kingRoom1,
        def.coverImage,
        PHOTO.suite2,
      ];

      const roomData = {
        propertyId: property._id,
        hotelAccountId: hotel._id,
        name: rDef.name,
        code: rDef.code,
        category: rDef.category,
        viewType: rDef.viewType,
        outdoorSpace: rDef.outdoorSpace,
        description: rDef.description,
        maxOccupancy: rDef.maxOccupancy,
        bedConfig: rDef.bedConfig,
        bedding: {
          primaryBed: rDef.primaryBed,
          bedCount: rDef.bedCount,
          allowsRollaway: rDef.roomSizeSqm >= 30,
          rollawayFee: Math.round(rDef.basePricePerNight * 0.14),
          allowsCrib: true,
        },
        bathroom: {
          hasTub: Boolean(rDef.hasTub),
          hasWalkInShower: true,
          hasDoubleVanity: Boolean(rDef.hasDoubleVanity),
          bathroomCount: rDef.category === 'PENTHOUSE' || rDef.category === 'VILLA' ? 2 : 1,
        },
        roomSizeSqm: rDef.roomSizeSqm,
        totalUnits: rDef.totalUnits,
        basePricePerNight: rDef.basePricePerNight,
        pricing: {
          basePricePerNight: rDef.basePricePerNight,
          extraAdultRate: Math.round(rDef.basePricePerNight * 0.15),
          extraChildRate: Math.round(rDef.basePricePerNight * 0.08),
        },
        mealPlan: rDef.mealPlan,
        isSmokingAllowed: def.smokingPolicy.allowed && rDef.outdoorSpace !== 'NONE',
        isAccessible: true,
        amenities: rDef.amenities,
        images: roomImages,
        isActive: true,
      };

      const room = await RoomType.findOneAndUpdate(
        { propertyId: property._id, code: rDef.code },
        { $set: roomData },
        { upsert: true, new: true }
      );
      totalRoomsUpserted++;

      // Seed 60-day availability without touching existing bookedUnits
      const bulkOps = [];
      for (let d = 0; d < 60; d++) {
        const dt = new Date(today.getTime() + d * 86400000);
        bulkOps.push({
          updateOne: {
            filter: { roomTypeId: room._id, date: dt },
            update: {
              $setOnInsert: {
                propertyId: property._id,
                hotelAccountId: hotel._id,
                roomTypeId: room._id,
                date: dt,
                totalUnits: rDef.totalUnits,
                bookedUnits: 0,
                blockedUnits: 0,
                isClosed: false,
              },
            },
            upsert: true,
          },
        });
      }
      await Availability.bulkWrite(bulkOps);

      // Optional Fri-Sat Weekend RatePlan
      if (def.weekendPremiumPct && def.weekendPremiumPct > 0) {
        await RatePlan.findOneAndUpdate(
          { propertyId: property._id, roomTypeId: room._id, name: 'Weekend Peak Rate' },
          {
            $set: {
              propertyId: property._id,
              hotelAccountId: hotel._id,
              roomTypeId: room._id,
              name: 'Weekend Peak Rate',
              type: 'WEEKEND',
              adjustmentType: 'PERCENTAGE_INCREASE',
              adjustmentValue: def.weekendPremiumPct,
              validFrom,
              validTo,
              daysOfWeek: [5, 6],
              isActive: true,
              priority: 5,
            },
          },
          { upsert: true, new: true }
        );
      }
    }

    // 7. Optional PromoCode
    if (def.promoCode) {
      await PromoCode.findOneAndUpdate(
        { hotelAccountId: hotel._id, code: def.promoCode.code },
        {
          $set: {
            hotelAccountId: hotel._id,
            propertyId: property._id,
            code: def.promoCode.code,
            description: def.promoCode.description,
            discountType: def.promoCode.discountType,
            discountValue: def.promoCode.discountValue,
            maxDiscountAmount: def.promoCode.maxDiscountAmount,
            minNights: def.promoCode.minNights || 1,
            validFrom,
            validTo,
            isActive: true,
          },
          $setOnInsert: { currentUses: 0 },
        },
        { upsert: true, new: true }
      );
    }

    // 8. Ingest Rich RAG Knowledge Document into MongoDB + Pinecone
    const docTitle = `${def.propertyName} Official Guest Compendium & Policies`;
    const existingDoc = await KnowledgeDocument.findOne({
      propertyId: property._id,
      title: docTitle,
    });
    if (existingDoc) {
      await DocumentIngestionService.deleteDocument(existingDoc._id.toString()).catch(() => {});
    }

    const handbookText = buildPropertyKnowledgeHandbook(def);
    const buf = Buffer.from(handbookText, 'utf-8');
    try {
      const doc = await DocumentIngestionService.ingest({
        file: {
          buffer: buf,
          originalname: `${def.propertySlug}-handbook.txt`,
          mimetype: 'text/plain',
          size: buf.length,
        },
        title: docTitle,
        hotelAccountId: hotel._id,
        propertyId: property._id,
        uploadedBy: {
          userId: superAdmin._id as Types.ObjectId,
          userRole: 'SUPER_ADMIN',
          userEmail: superAdmin.email,
        },
      });
      totalDocsIndexed++;
      console.log(
        `  ✅ ${def.propertyName} | ${def.rooms.length} rooms | RAG indexed (${doc.stats.smallChunkCount} vectors)`
      );
    } catch (ragErr: any) {
      console.error(`  ⚠️ RAG ingestion failed for ${def.propertyName}:`, ragErr?.message || ragErr);
    }

    const minRate = Math.min(...def.rooms.map((r) => r.basePricePerNight));
    summaryRows.push({
      City: def.address.city,
      Property: def.propertyName,
      Type: def.propertyType,
      Rooms: def.rooms.length,
      FromPKR: minRate.toLocaleString(),
      Pets: def.petPolicy.allowed ? 'YES' : 'NO',
      Promo: def.promoCode?.code || '-',
      AdminEmail: def.adminEmail,
    });
  }

  // 9. Ensure FeaturedDestination entries cover Swat & Multan too
  const newDestinations = [
    {
      city: 'Lahore',
      country: 'Pakistan',
      countryCode: 'PK',
      subtitle: 'Historic Mughal grandeur, Gulberg fine dining & 5-star hospitality',
      coverImage: PHOTO.heritageArch,
      displayOrder: 1,
      targetCountries: ['PK', 'ALL'],
      isActive: true,
      isPopular: true,
    },
    {
      city: 'Islamabad',
      country: 'Pakistan',
      countryCode: 'PK',
      subtitle: 'Margalla Hills serenity, Diplomatic luxury & Centaurus skyline',
      coverImage: PHOTO.luxExterior,
      displayOrder: 2,
      targetCountries: ['PK', 'ALL'],
      isActive: true,
      isPopular: true,
    },
    {
      city: 'Karachi',
      country: 'Pakistan',
      countryCode: 'PK',
      subtitle: 'Arabian Sea luxury towers, Civil Lines dining & corporate hubs',
      coverImage: PHOTO.luxPool,
      displayOrder: 3,
      targetCountries: ['PK', 'ALL'],
      isActive: true,
      isPopular: true,
    },
    {
      city: 'Murree',
      country: 'Pakistan',
      countryCode: 'PK',
      subtitle: 'Bhurban pine ridges, Kashmir Valley vistas & mountain golf',
      coverImage: PHOTO.pineLodge,
      displayOrder: 4,
      targetCountries: ['PK', 'ALL'],
      isActive: true,
      isPopular: true,
    },
    {
      city: 'Swat',
      country: 'Pakistan',
      countryCode: 'PK',
      subtitle: 'Malam Jabba ski slopes & emerald Hindu Kush valleys',
      coverImage: PHOTO.mountainResort,
      displayOrder: 5,
      targetCountries: ['PK', 'ALL'],
      isActive: true,
      isPopular: true,
    },
    {
      city: 'Multan',
      country: 'Pakistan',
      countryCode: 'PK',
      subtitle: 'City of Saints heritage & Southern Punjab business hospitality',
      coverImage: PHOTO.businessRoom,
      displayOrder: 6,
      targetCountries: ['PK', 'ALL'],
      isActive: true,
      isPopular: true,
    },
  ];

  for (const dest of newDestinations) {
    await FeaturedDestination.findOneAndUpdate(
      { city: dest.city, country: dest.country },
      { $set: dest },
      { upsert: true, new: true }
    );
  }

  const [totalProps, totalLahoreProps, totalRoomTypes, totalKnowledgeDocs] = await Promise.all([
    Property.countDocuments({ status: 'PUBLISHED' }),
    Property.countDocuments({ status: 'PUBLISHED', 'address.city': /^lahore$/i }),
    RoomType.countDocuments({ isActive: true }),
    KnowledgeDocument.countDocuments({ status: 'INDEXED' }),
  ]);

  console.log('\n=====================================================================');
  console.log('🎉 REAL HOTELS FLOOD SEED COMPLETE!');
  console.log(`New Hotels Upserted   : ${totalHotelsUpserted}`);
  console.log(`New Rooms Upserted    : ${totalRoomsUpserted}`);
  console.log(`RAG Handbooks Indexed : ${totalDocsIndexed} / ${REAL_HOTELS.length}`);
  console.log(`Platform Totals Now   : ${totalProps} published properties (${totalLahoreProps} in Lahore!), ${totalRoomTypes} active rooms, ${totalKnowledgeDocs} indexed RAG docs`);
  console.log('=====================================================================\n');
  console.table(summaryRows);

  await mongoose.disconnect();
}

seedRealPakistanHotels().catch((err) => {
  console.error('❌ Real hotels seed failed:', err);
  process.exit(1);
});
