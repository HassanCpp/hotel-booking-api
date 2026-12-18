import { OpenAI } from 'openai';
import { env } from '../../config/env';

export type PreflightRoute = 'SMALL_TALK' | 'OUT_OF_SCOPE' | 'PROPERTY_INQUIRY';

export const DEFAULT_OUT_OF_SCOPE_MESSAGE =
  'I apologize, I am exclusively your Hotel Marketplace AI Concierge and can only assist with discovering stays, comparing amenities, verified hotel policies, room availability, pricing, and reservations on our platform. How may I assist you with your stay?';

export interface PreflightResult {
  route: PreflightRoute;
  rewrittenQuery: string;
  isFollowUp: boolean;
  intentSummary: string;
  directAnswer?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export class PreflightService {
  private static openaiClient: OpenAI | null = null;

  private static getOpenAI(): OpenAI {
    if (!this.openaiClient) {
      this.openaiClient = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    }
    return this.openaiClient;
  }

  /**
   * Fast-path patterns for purely conversational greetings/confirmations
   * (including polite two-part combinations like "Yes, go ahead" or "Okay, thanks")
   * that never need an extra LLM round-trip during live voice turns.
   */
  private static readonly FAST_CONVERSATIONAL_REGEX =
    /^(?:(?:hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you|thank you so much|yes|yeah|yep|yup|no|nope|okay|ok|sure|alright|all right|please|sounds good|go ahead|please go ahead|confirm|confirmed|correct|that works|perfect|great|bye|goodbye)(?:[\s,!.]+\s*)?){1,3}[!?.\s]*$/i;

  /**
   * Zero-latency off-topic blocker for unmistakable non-hospitality domains
   * (coding/CS, politics, homework/essays, exams, recipes) so violations block in 0ms.
   */
  private static readonly FAST_OFF_TOPIC_REGEX =
    /\b(linked\s*lists?|data\s*structures?|binary\s*(search|tree)|algorithm|python|javascript|typescript|c\+\+|java\s+code|leetcode|sql\s+query|president\s+of|prime\s+minister|george\s+washington|joe\s+biden|donald\s+trump|abraham\s+lincoln|barack\s+obama|write\s+(me\s+)?an?\s+essay|my\s+assignment|homework|ielts|calculus|quadratic\s+equation|recipe\s+for)\b/i;

  /**
   * Zero-latency fast-path for unmistakably in-domain hotel/booking utterances
   * (ONLY evaluated after FAST_OFF_TOPIC_REGEX passes) — eliminates 800-1800ms LLM gating lag
   * on routine hotel discovery, availability, pricing, policy, and reservation turns.
   */
  private static readonly FAST_HOSPITALITY_REGEX =
    /\b(hotel|hotels|stay|stays|property|properties|resort|resorts|villa|villas|boutique|apartment|apartments|dorm|dorms|ryokan|penthouse|lodge|glamping|room|rooms|suite|suites|pod|pods|bed|beds|book|booking|reserve|reservation|reservations|cancel|cancellation|check[\s-]?in|check[\s-]?out|available|availability|price|prices|pricing|rate|rates|quote|night|nights|guest|guests|adult|adults|child|children|pool|spa|breakfast|parking|wifi|wi-fi|pet|pets|smoking|laundry|amenities|amenity|policy|policies|promo|discount|voucher|reference|bk-|lahore|karachi|islamabad|hunza|skardu|gwadar|peshawar|murree|bhurban|swat|malam\s+jabba|multan|dubai|tokyo|bali|saudi|istanbul|london|grand\s+heritage|milli|gulberg|johar\s+town|dha|mall\s+road|emporium|pearl\s*continental|pc\s+lahore|nishat|avari|faletti|ramada|luxus|indigo\s+heights|best\s+western|penta\s+square|nine\s+tree|hotel\s+nova|royal\s+swiss|serena|marriott|movenpick|mövenpick|burj|shinjuku|ubud|al\s*ula|serene|margalla|mayfair|bosphorus)\b|@[a-z0-9.-]+\.[a-z]{2,}/i;

  /**
   * Ultra-low-latency domain classifier dedicated to live WebRTC voice turns.
   * Zero-ms regex fast-paths handle clear hospitality & clear off-topic turns instantly;
   * ambiguous inputs fall back to a ~4-token gpt-4o-mini classifier.
   */
  public static async classifyVoiceTurn(
    rawQuery: string,
    history: ChatMessage[] = [],
    propertyName?: string
  ): Promise<{ allowed: boolean; route: PreflightRoute; refusalText?: string }> {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      return { allowed: false, route: 'OUT_OF_SCOPE', refusalText: DEFAULT_OUT_OF_SCOPE_MESSAGE };
    }

    // 1. Instant 0ms block for obvious off-topic subjects (checked FIRST so mixed prompts can't slip through)
    if (this.FAST_OFF_TOPIC_REGEX.test(trimmed)) {
      return {
        allowed: false,
        route: 'OUT_OF_SCOPE',
        refusalText: DEFAULT_OUT_OF_SCOPE_MESSAGE,
      };
    }

    // 2. Instant 0ms pass for short greetings/confirmations
    if (trimmed.length <= 42 && this.FAST_CONVERSATIONAL_REGEX.test(trimmed)) {
      return {
        allowed: true,
        route: history.length > 0 ? 'PROPERTY_INQUIRY' : 'SMALL_TALK',
      };
    }

    // 3. Instant 0ms pass for unmistakable hospitality / hotel booking turns
    if (this.FAST_HOSPITALITY_REGEX.test(trimmed)) {
      return {
        allowed: true,
        route: 'PROPERTY_INQUIRY',
      };
    }

    const openai = this.getOpenAI();
    const systemPrompt = `You are a strict domain classifier for a Hotel Marketplace Voice Concierge (Property: ${
      propertyName || 'All Marketplace Stays'
    }).
Reply ONLY with JSON: {"ok":true} or {"ok":false}.
{"ok":true}: greetings, pleasantries, hotel/stay discovery, cities/destinations, amenities, policies, check-in/out, rooms, dates, pricing, promo codes, booking/lookup/cancelling reservations, OR guest contact details/confirmations continuing a hotel conversation.
{"ok":false}: coding/programming/algorithms, politics/presidents/history, homework/essays/exams, math, recipes, medical/legal advice, or general trivia unrelated to hospitality.`;

    try {
      const messages: any[] = [{ role: 'system', content: systemPrompt }];
      for (const msg of history.slice(-4)) {
        messages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          content: msg.content.slice(0, 240),
        });
      }
      messages.push({ role: 'user', content: trimmed });

      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages,
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: 12,
      });

      const parsed = JSON.parse(completion.choices[0]?.message?.content || '{"ok":true}');
      if (parsed.ok === false) {
        return {
          allowed: false,
          route: 'OUT_OF_SCOPE',
          refusalText: DEFAULT_OUT_OF_SCOPE_MESSAGE,
        };
      }
      return { allowed: true, route: 'PROPERTY_INQUIRY' };
    } catch (err) {
      console.error('Voice gate classification error, allowing fallback to model prompt:', err);
      return { allowed: true, route: 'PROPERTY_INQUIRY' };
    }
  }

  /**
   * Preflight classification & query rewriting.
   * Resolves conversational references, classifies intent, and short-circuits small talk.
   */
  public static async analyze(
    rawQuery: string,
    history: ChatMessage[] = [],
    propertyName?: string,
    options?: { fastVoiceGate?: boolean }
  ): Promise<PreflightResult> {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      return {
        route: 'SMALL_TALK',
        rewrittenQuery: '',
        isFollowUp: false,
        intentSummary: 'Empty query',
        directAnswer: 'Hello! How may I assist you with your stay today?',
      };
    }

    // Zero-latency fast-path for short unambiguous greetings/confirmations in voice gating
    if (options?.fastVoiceGate && trimmed.length <= 32 && this.FAST_CONVERSATIONAL_REGEX.test(trimmed)) {
      return {
        route: history.length > 0 ? 'PROPERTY_INQUIRY' : 'SMALL_TALK',
        rewrittenQuery: trimmed,
        isFollowUp: history.length > 0,
        intentSummary: 'Fast-path conversational turn',
      };
    }

    const openai = this.getOpenAI();

    // System prompt enforcing strict classification and query disambiguation
    const systemPrompt = `You are the Preflight Query Router for a luxury Hotel Marketplace & Booking Concierge AI.
Target Property: ${propertyName || 'Hotel Marketplace (All Properties)'}

Your tasks:
1. Classify the user message into one of three routes:
   - "SMALL_TALK": Greetings, compliments, pleasantries, goodbyes, questions about who you are (e.g., "hi", "thanks", "who are you?", "good morning").
   - "OUT_OF_SCOPE": Anything unrelated to hotels, stays, accommodations, hospitality, travel/destination stays, property amenities/policies, room availability, pricing/quotes, promo codes, or managing reservations.
     STRICTLY mark as "OUT_OF_SCOPE": computer science/data structures/algorithms/programming (e.g., "linked lists", "data structures", "write python code"), politics/presidents/history/current events (e.g., "who is president of America", "George Washington"), school assignments/essays/homework/exams (e.g., "can you help me with my assignment", "write an essay", "500 words on...", "prepare IELTS"), math, recipes, medical/legal advice, or general trivia — including follow-up questions about an off-topic subject or noisy ASR phrasings of them.
   - "PROPERTY_INQUIRY": Any question or request about hotels, cities/destinations for stays, property comparison, amenities, policies, check-in/out, fees, parking, dining, room types, availability, pricing/quotes, promo codes, creating/checking/cancelling reservations, OR any guest follow-up details (e.g., guest name, email, phone number, dates, room choice, "yes"/"okay"/"confirm") when the recent conversation history shows an ongoing hotel or booking flow.

2. Query Disambiguation & Rewriting:
   - If the user uses pronouns or follow-up references (e.g. "is it heated?", "how much is that?"), use the conversation history to replace pronouns with the exact entity mentioned previously.
   - If the user provides a bare noun (e.g. "parking", "pool", "breakfast"), rewrite it into an explicit information request (e.g. "What are the parking options, rules, and valet fees?").
   - If the query is already explicit, keep it clear and direct.

3. Fast Direct Answer:
   - If route is "SMALL_TALK", provide a warm, 1-2 sentence luxury hotel concierge greeting or acknowledgment in "directAnswer".
   - If route is "OUT_OF_SCOPE", set "directAnswer" to a polite 1-2 sentence refusal explaining that you only assist with hotels, property policies, and reservations on this platform (never answer or outline the off-topic question).

Return ONLY a strict JSON object with this exact shape:
{
  "route": "SMALL_TALK" | "OUT_OF_SCOPE" | "PROPERTY_INQUIRY",
  "rewrittenQuery": "string",
  "isFollowUp": boolean,
  "intentSummary": "string",
  "directAnswer": "string | null"
}`;

    try {
      const messages: any[] = [{ role: 'system', content: systemPrompt }];

      // Include up to 6 recent messages from history
      const recentHistory = history.slice(-6);
      for (const msg of recentHistory) {
        messages.push({
          role: msg.role === 'assistant' ? 'assistant' : 'user',
          content: msg.content,
        });
      }

      messages.push({ role: 'user', content: trimmed });

      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages,
        response_format: { type: 'json_object' },
        temperature: 0.1,
        max_tokens: options?.fastVoiceGate ? 120 : 250,
      });

      const content = completion.choices[0]?.message?.content || '{}';
      const parsed = JSON.parse(content);

      return {
        route: parsed.route || 'PROPERTY_INQUIRY',
        rewrittenQuery: parsed.rewrittenQuery || trimmed,
        isFollowUp: Boolean(parsed.isFollowUp),
        intentSummary: parsed.intentSummary || '',
        directAnswer: parsed.directAnswer || undefined,
      };
    } catch (err) {
      console.error('Preflight analysis error, falling back to PROPERTY_INQUIRY:', err);
      return {
        route: 'PROPERTY_INQUIRY',
        rewrittenQuery: trimmed,
        isFollowUp: false,
        intentSummary: 'Fallback',
      };
    }
  }
}
