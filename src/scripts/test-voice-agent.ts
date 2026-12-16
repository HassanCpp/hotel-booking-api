import http from 'node:http';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../app';
import { env } from '../config/env';
import { Property } from '../models/Property';
import { RoomType } from '../models/RoomType';
import { Booking } from '../models/Booking';
import { ChatSession } from '../models/ChatSession';
import { User } from '../models/User';
import { checkAvailability } from '../utils/availability';
import { calculateStayPricing } from '../utils/rateEngine';
import { VoiceRealtimeService } from '../services/ai/voice-realtime.service';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function futureDateStr(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return d.toISOString().split('T')[0];
}

async function httpJson(
  baseUrl: string,
  path: string,
  token: string,
  body: Record<string, unknown>
): Promise<{ status: number; json: any; ms: number }> {
  const t0 = Date.now();
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, json, ms: Date.now() - t0 };
}

async function runVoiceAgentTests() {
  console.log('\n==============================================================');
  console.log('🎙️  VOICE AGENT & BOOKING SAFETY END-TO-END TEST SUITE');
  console.log('==============================================================\n');

  await mongoose.connect(env.MONGO_URI);
  console.log('✅ Connected to MongoDB.');

  // Start Express API on ephemeral local port for full HTTP route testing
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 5099;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;
  console.log(`✅ Ephemeral test API listening at ${baseUrl}`);

  const testSessionIds: string[] = [];
  const createdBookingIds: string[] = [];
  let createdGuestUser1Id: string | null = null;
  let createdGuestUser2Id: string | null = null;

  try {
    // 1. Resolve a published property + active room type
    const property = await Property.findOne({ status: 'PUBLISHED' }).lean();
    assert(property, 'No PUBLISHED property found in database.');
    const roomType = await RoomType.findOne({ propertyId: property._id, isActive: true }).lean();
    assert(roomType, `No active RoomType found for property "${property.name}".`);
    console.log(`🏨 Test Property: "${property.name}" | Room: "${roomType.name}" (max ${roomType.maxOccupancy?.adults}A/${roomType.maxOccupancy?.children}C)`);

    // 2. Create two temporary GUEST users to test auth & ownership enforcement
    const ts = Date.now();
    const guest1 = await User.create({
      email: `voice_qa_owner_${ts}@example.com`,
      fullName: 'Voice QA Owner',
      role: 'GUEST',
      status: 'ACTIVE',
      savedProperties: [],
    });
    const guest2 = await User.create({
      email: `voice_qa_other_${ts}@example.com`,
      fullName: 'Voice QA Intruder',
      role: 'GUEST',
      status: 'ACTIVE',
      savedProperties: [],
    });
    createdGuestUser1Id = guest1._id.toString();
    createdGuestUser2Id = guest2._id.toString();

    const token1 = jwt.sign(
      { userId: guest1._id.toString(), role: 'GUEST' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );
    const token2 = jwt.sign(
      { userId: guest2._id.toString(), role: 'GUEST' },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );

    // -----------------------------------------------------------------
    // TEST 1: Realtime Ephemeral Session Mint (HANDS_FREE + PUSH_TO_TALK)
    // -----------------------------------------------------------------
    console.log('\n--- [TEST 1: Live OpenAI Realtime Ephemeral Session Mint] ---');
    const sidHandsFree = `qa_voice_hf_${ts}`;
    const sidPtt = `qa_voice_ptt_${ts}`;
    testSessionIds.push(sidHandsFree, sidPtt);

    const hfRes = await httpJson(baseUrl, '/marketplace/voice/session', token1, {
      propertyId: property._id.toString(),
      sessionId: sidHandsFree,
      turnMode: 'HANDS_FREE',
      noiseReduction: 'near_field',
      interruptResponse: true,
    });
    assert(hfRes.status === 200 && hfRes.json?.success, `HANDS_FREE barge-in session failed: ${JSON.stringify(hfRes.json)}`);
    assert(typeof hfRes.json.data.ephemeralKey === 'string' && hfRes.json.data.ephemeralKey.length > 10, 'Missing ephemeralKey');
    assert(hfRes.json.data.propertyName === property.name, 'Property name mismatch');
    console.log(`✅ HANDS_FREE barge-in session (interrupt_response: true) minted cleanly (${hfRes.ms}ms) | model=${hfRes.json.data.model} | voice=${hfRes.json.data.voice}`);

    const shieldRes = await httpJson(baseUrl, '/marketplace/voice/session', token1, {
      propertyId: property._id.toString(),
      sessionId: sidHandsFree,
      turnMode: 'HANDS_FREE',
      noiseReduction: 'near_field',
      interruptResponse: false,
    });
    assert(shieldRes.status === 200 && shieldRes.json?.success, `Noise Shield session failed: ${JSON.stringify(shieldRes.json)}`);
    console.log(`✅ HANDS_FREE Noise Shield session (interrupt_response: false) minted cleanly (${shieldRes.ms}ms)`);

    const pttRes = await httpJson(baseUrl, '/marketplace/voice/session', token1, {
      propertyId: property._id.toString(),
      sessionId: sidPtt,
      turnMode: 'PUSH_TO_TALK',
      noiseReduction: 'near_field',
    });
    assert(pttRes.status === 200 && pttRes.json?.success, `PUSH_TO_TALK session failed: ${JSON.stringify(pttRes.json)}`);
    assert(typeof pttRes.json.data.ephemeralKey === 'string', 'Missing PTT ephemeralKey');
    console.log(`✅ PUSH_TO_TALK session (turn_detection: null) minted cleanly (${pttRes.ms}ms)`);

    // Allow non-blocking ChatSession save to settle and verify DB persistence
    await new Promise((r) => setTimeout(r, 400));
    const savedSess = await ChatSession.findOne({ sessionId: sidHandsFree }).lean();
    assert(savedSess && savedSess.channel === 'VOICE', 'Voice ChatSession was not persisted');
    console.log('✅ Non-blocking VOICE ChatSession persisted to MongoDB.');

    // -----------------------------------------------------------------
    // TEST 2: Mid-Call Property Context Refresh Endpoint
    // -----------------------------------------------------------------
    console.log('\n--- [TEST 2: Mid-Call Property Context Update] ---');
    const ctxProp = await httpJson(baseUrl, '/marketplace/voice/context', token1, {
      propertyId: property._id.toString(),
    });
    assert(ctxProp.status === 200 && ctxProp.json?.data?.propertyName === property.name, 'Context update failed for property');
    assert(ctxProp.json.data.instructions.includes(property.name), 'Updated instructions do not mention property');

    const ctxGlobal = await httpJson(baseUrl, '/marketplace/voice/context', token1, {});
    assert(ctxGlobal.status === 200 && ctxGlobal.json?.data?.propertyName === 'All Marketplace Stays', 'Global context reset failed');
    console.log(`✅ Mid-call context refresh verified (${ctxProp.ms}ms).`);

    // -----------------------------------------------------------------
    // TEST 3: Voice Domain Gate (Fast-path, In-Scope, Out-of-Scope)
    // -----------------------------------------------------------------
    console.log('\n--- [TEST 3: Voice Domain Gate Performance & Accuracy] ---');
    const fastGate = await httpJson(baseUrl, '/marketplace/voice/gate', token1, {
      transcript: 'Yes, go ahead',
      history: [{ role: 'assistant', content: 'Would you like me to check rooms for those dates?' }],
      propertyId: property._id.toString(),
      propertyName: property.name,
      sessionId: sidHandsFree,
    });
    assert(fastGate.status === 200 && fastGate.json?.data?.allowed === true, 'Fast-path confirmation should be allowed');
    assert(fastGate.ms < 500, `Fast-path confirmation unexpectedly slow: ${fastGate.ms}ms`);
    console.log(`✅ Fast-path confirmation allowed in ${fastGate.ms}ms (no LLM round-trip).`);

    const inScopeGate = await httpJson(baseUrl, '/marketplace/voice/gate', token1, {
      transcript: 'What rooms are available for two adults next month?',
      history: [],
      propertyId: property._id.toString(),
      propertyName: property.name,
      sessionId: sidHandsFree,
    });
    assert(inScopeGate.status === 200 && inScopeGate.json?.data?.allowed === true, 'In-scope hotel query should be allowed');
    console.log(`✅ In-scope hotel query allowed (${inScopeGate.ms}ms).`);

    const oosGate = await httpJson(baseUrl, '/marketplace/voice/gate', token1, {
      transcript: 'Can you write a Python binary search tree and explain time complexity?',
      history: [],
      propertyId: property._id.toString(),
      propertyName: property.name,
      sessionId: sidHandsFree,
    });
    assert(oosGate.status === 200 && oosGate.json?.data?.allowed === false, 'Out-of-scope CS prompt must be blocked');
    assert(oosGate.json.data.route === 'OUT_OF_SCOPE', 'Expected route=OUT_OF_SCOPE');
    assert(typeof oosGate.json.data.refusalText === 'string' && oosGate.json.data.refusalText.length > 10, 'Missing refusalText');
    await new Promise((r) => setTimeout(r, 300));
    const flaggedSess = await ChatSession.findOne({ sessionId: sidHandsFree }).lean();
    assert(flaggedSess?.status === 'FLAGGED' && flaggedSess?.flagReason === 'OUT_OF_SCOPE_INQUIRY', 'Session not flagged on OOS');
    console.log(`✅ Out-of-scope coding prompt blocked (${oosGate.ms}ms) & ChatSession flagged.`);

    // -----------------------------------------------------------------
    // TEST 4: Voice Tool Fast-Paths (Discover, RAG Evidence, Availability)
    // -----------------------------------------------------------------
    console.log('\n--- [TEST 4: Voice Tool Speed & Correctness] ---');
    const discRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'discover_marketplace_properties',
      arguments: { query: property.address.city },
      sessionId: sidHandsFree,
    });
    assert(discRes.status === 200 && discRes.json?.success, 'discover_marketplace_properties failed');
    const discPayload = JSON.parse(discRes.json.data.output);
    assert(Array.isArray(discPayload.properties) || Array.isArray(discPayload.availableProperties), 'Invalid discover payload');
    console.log(`✅ discover_marketplace_properties (batched aggregate + description field) succeeded in ${discRes.ms}ms.`);

    const ragRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'ask_property_policies_rag',
      arguments: { question: 'What is the check-in and check-out time?', propertyNameOrId: property.name },
      sessionId: sidHandsFree,
    });
    assert(ragRes.status === 200 && ragRes.json?.success, 'ask_property_policies_rag failed');
    const ragPayload = JSON.parse(ragRes.json.data.output);
    assert(typeof ragPayload.found === 'boolean', 'Expected fast VOICE retrieval-only payload with boolean `found`');
    console.log(`✅ ask_property_policies_rag (VOICE retrieval-only fast-path, found=${ragPayload.found}) completed in ${ragRes.ms}ms.`);

    const checkIn = futureDateStr(25);
    const checkOut = futureDateStr(28);
    const availToolRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'check_room_availability',
      arguments: { propertyIdOrName: property.name, checkIn, checkOut, adults: 1, rooms: 1 },
      sessionId: sidHandsFree,
    });
    assert(availToolRes.status === 200 && availToolRes.json?.success, 'check_room_availability failed');
    const availPayload = JSON.parse(availToolRes.json.data.output);
    assert(availPayload.propertyName === property.name, 'Availability tool property mismatch');
    console.log(`✅ check_room_availability (batched rateEngine) completed in ${availToolRes.ms}ms (${availPayload.totalAvailableOptions} options).`);

    // Verify batched calculateStayPricing produces valid multi-night breakdown
    const pricingCheck = await calculateStayPricing({
      roomTypeId: roomType._id,
      hotelAccountId: property.hotelAccountId,
      checkIn,
      checkOut,
      rooms: 1,
    });
    assert(pricingCheck.nightsBreakdown.length === 3, `Expected 3 nights breakdown, got ${pricingCheck.nightsBreakdown.length}`);
    assert(pricingCheck.totalAmount > 0, 'Total amount must be > 0');
    console.log(`✅ Batched calculateStayPricing verified (${pricingCheck.nightsBreakdown.length} nights, ${pricingCheck.currency} ${pricingCheck.totalAmount}).`);

    // -----------------------------------------------------------------
    // TEST 5: execute_reservation Validation Hardening & Atomic Lifecycle
    // -----------------------------------------------------------------
    console.log('\n--- [TEST 5: execute_reservation Validation & Ownership Hardening] ---');

    // 5a: Past date rejection
    const pastRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'execute_reservation',
      arguments: {
        propertyIdOrName: property.name,
        roomTypeId: roomType._id.toString(),
        checkIn: '2020-01-10',
        checkOut: '2020-01-12',
        adults: 1,
        rooms: 1,
        guest: { fullName: guest1.fullName, email: guest1.email, phone: '+923001234567' },
      },
      sessionId: sidHandsFree,
    });
    const pastPayload = JSON.parse(pastRes.json.data.output);
    assert(pastPayload.error && /past/i.test(pastPayload.error), `Expected past-date error, got: ${pastRes.json.data.output}`);
    console.log('✅ Rejected past check-in date.');

    // 5b: Inverted date rejection
    const invRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'execute_reservation',
      arguments: {
        propertyIdOrName: property.name,
        roomTypeId: roomType._id.toString(),
        checkIn: checkOut,
        checkOut: checkIn,
        adults: 1,
        rooms: 1,
        guest: { fullName: guest1.fullName, email: guest1.email, phone: '+923001234567' },
      },
      sessionId: sidHandsFree,
    });
    const invPayload = JSON.parse(invRes.json.data.output);
    assert(invPayload.error && /strictly after/i.test(invPayload.error), `Expected check-out > check-in error, got: ${invRes.json.data.output}`);
    console.log('✅ Rejected check-out <= check-in.');

    // 5c: Max occupancy rejection
    const occRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'execute_reservation',
      arguments: {
        propertyIdOrName: property.name,
        roomTypeId: roomType._id.toString(),
        checkIn,
        checkOut,
        adults: 99,
        rooms: 1,
        guest: { fullName: guest1.fullName, email: guest1.email, phone: '+923001234567' },
      },
      sessionId: sidHandsFree,
    });
    const occPayload = JSON.parse(occRes.json.data.output);
    assert(occPayload.error && /capacity/i.test(occPayload.error), `Expected max-occupancy error, got: ${occRes.json.data.output}`);
    console.log('✅ Rejected booking exceeding room max occupancy.');

    // 5d: Invalid promo code rejection
    const promoRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'execute_reservation',
      arguments: {
        propertyIdOrName: property.name,
        roomTypeId: roomType._id.toString(),
        checkIn,
        checkOut,
        adults: 1,
        rooms: 1,
        promoCode: 'FAKE_PROMO_DOES_NOT_EXIST_999',
        guest: { fullName: guest1.fullName, email: guest1.email, phone: '+923001234567' },
      },
      sessionId: sidHandsFree,
    });
    const promoPayload = JSON.parse(promoRes.json.data.output);
    assert(promoPayload.error && /promo code/i.test(promoPayload.error), `Expected invalid promo error, got: ${promoRes.json.data.output}`);
    console.log('✅ Rejected invalid promo code instead of silently ignoring it.');

    // 5e: Valid booking + idempotency + cross-guest cancel protection + owner cancel & inventory restoration
    const availBefore = await checkAvailability({
      roomTypeId: roomType._id,
      propertyId: property._id,
      checkIn,
      checkOut,
      requestedRooms: 1,
    });

    const idempKey = `voice-qa-idemp-${ts}`;
    const bookRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'execute_reservation',
      arguments: {
        propertyIdOrName: property.name,
        roomTypeId: roomType._id.toString(),
        checkIn,
        checkOut,
        adults: 1,
        rooms: 1,
        idempotencyKey: idempKey,
        guest: { fullName: guest1.fullName, email: guest1.email, phone: '+923001234567' },
      },
      sessionId: sidHandsFree,
    });
    const bookPayload = JSON.parse(bookRes.json.data.output);
    assert(bookPayload.success && bookPayload.bookingReference, `Booking creation failed: ${bookRes.json.data.output}`);
    createdBookingIds.push(bookPayload.bookingId);
    assert(bookPayload.status === 'PENDING', 'New voice reservation must start as PENDING');
    console.log(`✅ Valid voice reservation created: ${bookPayload.bookingReference} (status=PENDING).`);

    // Verify idempotency
    const dupRes = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'execute_reservation',
      arguments: {
        propertyIdOrName: property.name,
        roomTypeId: roomType._id.toString(),
        checkIn,
        checkOut,
        adults: 1,
        rooms: 1,
        idempotencyKey: idempKey,
        guest: { fullName: guest1.fullName, email: guest1.email, phone: '+923001234567' },
      },
      sessionId: sidHandsFree,
    });
    const dupPayload = JSON.parse(dupRes.json.data.output);
    assert(dupPayload.success && dupPayload.isDuplicate === true, 'Idempotency retry should return isDuplicate=true');
    console.log('✅ Idempotency retry safely returned existing booking without double-booking.');

    // Cross-guest cancellation attempt MUST be blocked
    const hijackCancel = await httpJson(baseUrl, '/marketplace/voice/tool', token2, {
      toolName: 'cancel_reservation',
      arguments: {
        bookingReference: bookPayload.bookingReference,
        guestEmail: guest1.email,
        reason: 'Unauthorized attempt',
      },
      sessionId: sidHandsFree,
    });
    const hijackPayload = JSON.parse(hijackCancel.json.data.output);
    assert(hijackPayload.error && /authorized/i.test(hijackPayload.error), `Expected unauthorized cancel error, got: ${hijackCancel.json.data.output}`);
    console.log('✅ Blocked unauthorized cross-guest cancellation.');

    // Owner cancellation MUST succeed and release inventory
    const ownerCancel = await httpJson(baseUrl, '/marketplace/voice/tool', token1, {
      toolName: 'cancel_reservation',
      arguments: {
        bookingReference: bookPayload.bookingReference,
        guestEmail: guest1.email.toUpperCase(), // also tests case-insensitive email match
        reason: 'QA cleanup cancellation',
      },
      sessionId: sidHandsFree,
    });
    const ownerCancelPayload = JSON.parse(ownerCancel.json.data.output);
    assert(ownerCancelPayload.success && ownerCancelPayload.status === 'CANCELLED', `Owner cancel failed: ${ownerCancel.json.data.output}`);

    const availAfter = await checkAvailability({
      roomTypeId: roomType._id,
      propertyId: property._id,
      checkIn,
      checkOut,
      requestedRooms: 1,
    });
    assert(
      availAfter.minAvailableUnits === availBefore.minAvailableUnits,
      `Inventory mismatch after cancel: before=${availBefore.minAvailableUnits}, after=${availAfter.minAvailableUnits}`
    );
    console.log('✅ Owner cancellation succeeded (case-insensitive email) & room inventory fully restored.');

    // Sanity check tool schema converter
    const toolDefs = await VoiceRealtimeService.buildContextUpdate({ propertyId: property._id.toString() });
    assert(toolDefs.propertyName === property.name, 'VoiceRealtimeService.buildContextUpdate mismatch');

    console.log('\n==============================================================');
    console.log('🎉 ALL VOICE AGENT BACKEND & INTEGRATION TESTS PASSED!');
    console.log('==============================================================\n');
  } finally {
    // Cleanup temporary QA records
    if (createdBookingIds.length > 0) {
      await Booking.deleteMany({ _id: { $in: createdBookingIds } });
    }
    if (testSessionIds.length > 0) {
      await ChatSession.deleteMany({ sessionId: { $in: testSessionIds } });
    }
    const userIds = [createdGuestUser1Id, createdGuestUser2Id].filter(Boolean);
    if (userIds.length > 0) {
      await User.deleteMany({ _id: { $in: userIds } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
  }
}

runVoiceAgentTests().catch((err) => {
  console.error('\n❌ VOICE AGENT TEST SUITE FAILED:', err);
  process.exit(1);
});
