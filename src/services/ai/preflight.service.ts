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
  private static getOpenAI(): OpenAI {
    return new OpenAI({ apiKey: env.OPENAI_API_KEY });
  }

  /**
   * Preflight classification & query rewriting.
   * Resolves conversational references, classifies intent, and short-circuits small talk.
   */
  public static async analyze(
    rawQuery: string,
    history: ChatMessage[] = [],
    propertyName?: string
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
        max_tokens: 250,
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
