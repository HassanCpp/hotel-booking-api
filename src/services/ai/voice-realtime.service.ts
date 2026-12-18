import { toJsonSchema } from '@langchain/core/utils/json_schema';
import { bookingTools, resolveProperty, runWithBookingAuthContext } from './booking-tools';
import { buildBookingSystemPrompt } from './booking-graph.service';
import { PreflightService, DEFAULT_OUT_OF_SCOPE_MESSAGE, ChatMessage } from './preflight.service';
import { ChatSession } from '../../models/ChatSession';
import { env } from '../../config/env';

export interface RealtimeToolDefinition {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, any>;
}

/**
 * Strip JSON schema keywords not needed in OpenAI Realtime function schemas
 */
function sanitizeJsonSchema(schemaObj: any): Record<string, any> {
  if (!schemaObj || typeof schemaObj !== 'object') {
    return { type: 'object', properties: {} };
  }
  const cloned: Record<string, any> = {};
  for (const [k, v] of Object.entries(schemaObj)) {
    if (k === '$schema' || k === 'additionalProperties') continue;
    if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, any> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, any>)) {
        props[pk] = sanitizeJsonSchema(pv);
      }
      cloned.properties = props;
    } else if (k === 'items' && v && typeof v === 'object') {
      cloned.items = sanitizeJsonSchema(v);
    } else {
      cloned[k] = v;
    }
  }
  return cloned;
}

/**
 * Build OpenAI Realtime API tool definitions directly from our 7 LangChain booking tools
 */
export function getRealtimeToolDefinitions(): RealtimeToolDefinition[] {
  return bookingTools.map((t: any) => {
    const rawJsonSchema = toJsonSchema(t.schema);
    return {
      type: 'function',
      name: t.name,
      description: t.description || '',
      parameters: sanitizeJsonSchema(rawJsonSchema),
    };
  });
}

export interface CreateVoiceSessionParams {
  propertyId?: string;
  sessionId?: string;
  turnMode?: 'HANDS_FREE' | 'PUSH_TO_TALK';
  noiseReduction?: 'near_field' | 'far_field' | 'none';
  interruptResponse?: boolean;
  authenticatedUser?: { id?: string; email?: string; fullName?: string; role?: string };
  clientIp?: string;
  userAgent?: string;
}

export class VoiceRealtimeService {
  /**
   * Resolves updated system instructions when a guest navigates to a different property mid-call.
   */
  static async buildContextUpdate(params: {
    propertyId?: string;
    authenticatedUser?: { id?: string; email?: string; fullName?: string; role?: string };
  }) {
    let property: any = null;
    if (params.propertyId) {
      property = await resolveProperty(params.propertyId);
    }

    const propertyName = property ? property.name : 'All Marketplace Stays';
    const propertyIdStr = property ? property._id.toString() : '';
    const instructions = buildBookingSystemPrompt(
      propertyName,
      propertyIdStr,
      params.authenticatedUser,
      true
    );

    return {
      propertyId: propertyIdStr || undefined,
      propertyName,
      instructions,
    };
  }

  /**
   * Mints a short-lived OpenAI Realtime ephemeral client secret for WebRTC
   * and registers/updates the Voice ChatSession for Super Admin surveillance.
   */
  static async createSession(params: CreateVoiceSessionParams) {
    if (!env.OPENAI_API_KEY) {
      throw new Error('OPENAI_API_KEY is not configured on the backend.');
    }

    let property: any = null;
    if (params.propertyId) {
      property = await resolveProperty(params.propertyId);
    }

    const propertyName = property ? property.name : 'All Marketplace Stays';
    const propertyIdStr = property ? property._id.toString() : '';
    const sessionId =
      (params.sessionId && params.sessionId.trim()) ||
      `voice_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    const model = env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1-mini';
    const voice = env.OPENAI_REALTIME_VOICE || 'marin';
    const instructions = buildBookingSystemPrompt(
      propertyName,
      propertyIdStr,
      params.authenticatedUser,
      true
    );
    const tools = getRealtimeToolDefinitions();

    const turnDetection =
      params.turnMode === 'PUSH_TO_TALK'
        ? null
        : {
            type: 'semantic_vad',
            eagerness: 'medium',
            create_response: false,
            interrupt_response: params.interruptResponse ?? true,
          };

    const noiseReductionConfig =
      params.noiseReduction === 'none'
        ? null
        : {
            type: params.noiseReduction || 'near_field',
          };

    const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        expires_after: {
          anchor: 'created_at',
          seconds: 600,
        },
        session: {
          type: 'realtime',
          model,
          output_modalities: ['audio'],
          instructions,
          tools,
          tool_choice: 'auto',
          audio: {
            input: {
              noise_reduction: noiseReductionConfig,
              transcription: {
                model: 'gpt-4o-mini-transcribe',
              },
              turn_detection: turnDetection,
            },
            output: {
              voice,
            },
          },
        },
      }),
    });

    const data: any = await response.json();
    if (!response.ok || !data?.value) {
      const msg = data?.error?.message || JSON.stringify(data) || 'Failed to create OpenAI Realtime client secret';
      throw new Error(msg);
    }

    // Persist/update surveillance ChatSession asynchronously so connect latency is not blocked by DB writes
    void (async () => {
      try {
        let chatSession = await ChatSession.findOne({ sessionId });
        if (!chatSession) {
          chatSession = new ChatSession({
            sessionId,
            channel: 'VOICE',
            guestId: params.authenticatedUser?.id || null,
            guestEmail: params.authenticatedUser?.email || null,
            guestName: params.authenticatedUser?.fullName || null,
            propertyId: property ? property._id : undefined,
            hotelAccountId: property ? property.hotelAccountId : undefined,
            ipAddress: params.clientIp || '127.0.0.1',
            userAgent: params.userAgent || 'WebRTC Voice Client',
            status: 'ACTIVE',
            messages: [],
          });
        } else {
          chatSession.channel = 'VOICE';
          if (params.authenticatedUser?.id && !chatSession.guestId) {
            chatSession.guestId = params.authenticatedUser.id as any;
            chatSession.guestEmail = params.authenticatedUser.email || null;
            chatSession.guestName = params.authenticatedUser.fullName || null;
          }
          chatSession.lastActivityAt = new Date();
        }
        await chatSession.save();
      } catch (err) {
        console.error('[VoiceRealtimeService] Failed to persist surveillance session:', err);
      }
    })();

    return {
      ephemeralKey: data.value as string,
      expiresAt: data.expires_at,
      sessionId,
      model,
      voice,
      propertyId: propertyIdStr || undefined,
      propertyName,
    };
  }

  /**
   * Securely executes one of the approved LangChain booking tools requested by the Voice AI model.
   */
  static async executeTool(params: {
    toolName: string;
    argumentsJson: string | Record<string, any>;
    sessionId?: string;
    authenticatedUser?: { id?: string; email?: string; fullName?: string; role?: string };
  }) {
    const startTime = Date.now();
    const targetTool: any = bookingTools.find((t) => t.name === params.toolName);
    if (!targetTool) {
      throw new Error(`Unauthorized or unknown voice tool: "${params.toolName}"`);
    }

    let parsedArgs: Record<string, any> = {};
    if (typeof params.argumentsJson === 'string') {
      try {
        parsedArgs = params.argumentsJson.trim() ? JSON.parse(params.argumentsJson) : {};
      } catch {
        throw new Error(`Invalid JSON arguments for tool "${params.toolName}"`);
      }
    } else if (params.argumentsJson && typeof params.argumentsJson === 'object') {
      parsedArgs = { ...params.argumentsJson };
    }

    // Default missing reservation guest identity to logged-in user if available
    if (params.toolName === 'execute_reservation' && params.authenticatedUser) {
      parsedArgs.guest = parsedArgs.guest || {};
      if (!parsedArgs.guest.email && params.authenticatedUser.email) {
        parsedArgs.guest.email = params.authenticatedUser.email;
      }
      if (!parsedArgs.guest.fullName && params.authenticatedUser.fullName) {
        parsedArgs.guest.fullName = params.authenticatedUser.fullName;
      }
    }

    const rawResult = await runWithBookingAuthContext(
      { ...(params.authenticatedUser || {}), channel: 'VOICE' },
      () => targetTool.invoke(parsedArgs)
    );
    const outputStr = typeof rawResult === 'string' ? rawResult : JSON.stringify(rawResult);

    let bookingAction: {
      type:
        | 'ROOMS_AVAILABLE'
        | 'QUOTE_GENERATED'
        | 'BOOKING_DETAILS_REQUIRED'
        | 'BOOKING_CONFIRMED'
        | 'BOOKING_CANCELLED'
        | 'GENERAL';
      data?: any;
    } = { type: 'GENERAL' };

    try {
      const parsedOut = JSON.parse(outputStr);
      if (params.toolName === 'prepare_booking_details' && parsedOut?.success && parsedOut?.bookingDraft) {
        bookingAction = { type: 'BOOKING_DETAILS_REQUIRED', data: parsedOut.bookingDraft };
      } else if (params.toolName === 'execute_reservation' && parsedOut?.success) {
        bookingAction = { type: 'BOOKING_CONFIRMED', data: parsedOut };
      } else if (params.toolName === 'cancel_reservation' && parsedOut?.success) {
        bookingAction = { type: 'BOOKING_CANCELLED', data: parsedOut };
      } else if (params.toolName === 'calculate_stay_quote' && !parsedOut?.error) {
        bookingAction = { type: 'QUOTE_GENERATED', data: parsedOut };
      } else if (params.toolName === 'check_room_availability' && !parsedOut?.error) {
        bookingAction = { type: 'ROOMS_AVAILABLE', data: parsedOut };
      }
    } catch {
      // non-JSON output fallback
    }

    return {
      toolName: params.toolName,
      output: outputStr,
      bookingAction,
      latencyMs: Date.now() - startTime,
    };
  }

  /**
   * Logs completed voice transcript turns to MongoDB ChatSession for Super Admin surveillance.
   */
  static async logTurn(params: {
    sessionId: string;
    role: 'user' | 'assistant';
    content: string;
    propertyId?: string;
    authenticatedUser?: { id?: string; email?: string; fullName?: string };
    clientIp?: string;
    userAgent?: string;
  }) {
    const cleanContent = params.content?.trim();
    if (!cleanContent) return;

    let property: any = null;
    if (params.propertyId) {
      property = await resolveProperty(params.propertyId);
    }

    let chatSession = await ChatSession.findOne({ sessionId: params.sessionId });
    if (!chatSession) {
      chatSession = new ChatSession({
        sessionId: params.sessionId,
        channel: 'VOICE',
        guestId: params.authenticatedUser?.id || null,
        guestEmail: params.authenticatedUser?.email || null,
        guestName: params.authenticatedUser?.fullName || null,
        propertyId: property ? property._id : undefined,
        hotelAccountId: property ? property.hotelAccountId : undefined,
        ipAddress: params.clientIp || '127.0.0.1',
        userAgent: params.userAgent || 'WebRTC Voice Client',
        status: 'ACTIVE',
        messages: [],
      });
    } else {
      chatSession.channel = 'VOICE';
      if (params.authenticatedUser?.id && !chatSession.guestId) {
        chatSession.guestId = params.authenticatedUser.id as any;
        chatSession.guestEmail = params.authenticatedUser.email || null;
        chatSession.guestName = params.authenticatedUser.fullName || null;
      }
    }

    const lastMsg = chatSession.messages[chatSession.messages.length - 1];
    const now = new Date();
    const isConsecutiveUserFragment =
      params.role === 'user' &&
      lastMsg &&
      lastMsg.role === 'user' &&
      lastMsg.route === 'VOICE_CONCIERGE' &&
      lastMsg.timestamp &&
      now.getTime() - new Date(lastMsg.timestamp).getTime() <= 20000;

    if (isConsecutiveUserFragment) {
      lastMsg.content = `${lastMsg.content} ${cleanContent}`.trim();
      lastMsg.timestamp = now;
    } else {
      chatSession.messages.push({
        role: params.role,
        content: cleanContent,
        route: 'VOICE_CONCIERGE',
        confidence: 'HIGH',
        citations: [],
        timestamp: now,
      });
    }
    chatSession.messageCount = chatSession.messages.length;
    chatSession.lastActivityAt = now;

    await chatSession.save();
  }

  /**
   * Code-level domain guardrail for WebRTC voice transcripts before triggering Realtime response.create.
   */
  static async evaluateTurnGate(params: {
    transcript: string;
    history?: ChatMessage[];
    propertyId?: string;
    propertyName?: string;
    sessionId?: string;
  }): Promise<{
    allowed: boolean;
    route: string;
    refusalText?: string;
  }> {
    const clean = (params.transcript || '').trim();
    if (!clean) {
      return { allowed: false, route: 'OUT_OF_SCOPE', refusalText: DEFAULT_OUT_OF_SCOPE_MESSAGE };
    }

    // Use client-supplied propertyName when available to skip per-turn MongoDB lookup
    let propertyName = params.propertyName?.trim() || 'All Marketplace Stays';
    if (!params.propertyName && params.propertyId) {
      const prop = await resolveProperty(params.propertyId);
      if (prop?.name) propertyName = prop.name;
    }

    const verdict = await PreflightService.classifyVoiceTurn(
      clean,
      Array.isArray(params.history) ? params.history : [],
      propertyName
    );

    if (!verdict.allowed) {
      const refusalText = verdict.refusalText || DEFAULT_OUT_OF_SCOPE_MESSAGE;
      if (params.sessionId) {
        // Non-blocking surveillance flag update
        void ChatSession.findOneAndUpdate(
          { sessionId: params.sessionId },
          { status: 'FLAGGED', flagReason: 'OUT_OF_SCOPE_INQUIRY' }
        ).catch(() => {});
      }
      return {
        allowed: false,
        route: 'OUT_OF_SCOPE',
        refusalText,
      };
    }

    return {
      allowed: true,
      route: verdict.route,
    };
  }
}
