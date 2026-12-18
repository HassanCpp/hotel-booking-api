import { Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { AuthRequest } from '../../types/auth.types';
import { AppError } from '../../middleware/errorHandler';
import { KnowledgeDocument } from '../../models/KnowledgeDocument';
import { KnowledgeChunk } from '../../models/KnowledgeChunk';
import { ChatSession } from '../../models/ChatSession';
import { DocumentIngestionService } from '../../services/ai/document-ingestion.service';
import { VectorService } from '../../services/ai/vector.service';

export class AdminKnowledgeController {
  /**
   * Super Admin: Upload platform-wide global knowledge document
   */
  public static async uploadGlobalDocument(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      if (!req.file) {
        throw new AppError('No file provided for upload', 400, 'FILE_REQUIRED');
      }

      const { title } = req.body;
      const docTitle = (title && title.trim()) || req.file.originalname.replace(/\.[^/.]+$/, '');

      const document = await DocumentIngestionService.ingest({
        file: {
          buffer: req.file.buffer,
          originalname: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
        },
        title: docTitle,
        hotelAccountId: null, // Platform-wide global doc
        propertyId: null,
        uploadedBy: {
          userId: new Types.ObjectId(req.user.id),
          userRole: req.user.role,
          userEmail: req.user.email,
        },
      });

      res.status(201).json({
        success: true,
        message: 'Global platform document uploaded and indexed successfully',
        data: document,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin: View all knowledge documents across all hotel tenants
   */
  public static async getAllDocuments(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const { hotelAccountId, status, page = 1, limit = 50 } = req.query;

      const filter: Record<string, any> = {};
      if (hotelAccountId) {
        filter.hotelAccountId = hotelAccountId;
      }
      if (status) {
        filter.status = status;
      }

      const skip = (Number(page) - 1) * Number(limit);

      const [documents, total] = await Promise.all([
        KnowledgeDocument.find(filter)
          .populate('hotelAccountId', 'name slug email')
          .populate('propertyId', 'name city')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(Number(limit))
          .lean(),
        KnowledgeDocument.countDocuments(filter),
      ]);

      res.status(200).json({
        success: true,
        data: {
          documents,
          pagination: {
            page: Number(page),
            limit: Number(limit),
            total,
            totalPages: Math.ceil(total / Number(limit)),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin: Inspect Pinecone vector index health & metrics
   */
  public static async getIndexHealth(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const health = await VectorService.getIndexHealth();
      const totalMongoChunks = await KnowledgeChunk.countDocuments();
      const totalMongoDocs = await KnowledgeDocument.countDocuments();

      res.status(200).json({
        success: true,
        data: {
          pinecone: health,
          mongodb: {
            totalDocuments: totalMongoDocs,
            totalChunks: totalMongoChunks,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin: Delete any document platform-wide
   */
  public static async deleteAnyDocument(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      await DocumentIngestionService.deleteDocument(id);

      res.status(200).json({
        success: true,
        message: 'Document and vectors deleted successfully by Super Admin',
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin Surveillance: List guest chat sessions platform-wide with filters, previews & KPI stats
   */
  public static async getChatSessions(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const {
        propertyId,
        hotelAccountId,
        status,
        channel,
        dateFrom,
        dateTo,
        search,
        page = 1,
        limit = 25,
      } = req.query;

      const filter: Record<string, any> = {};
      if (propertyId && typeof propertyId === 'string') filter.propertyId = propertyId;
      if (hotelAccountId && typeof hotelAccountId === 'string') filter.hotelAccountId = hotelAccountId;
      if (status && typeof status === 'string') filter.status = status;
      if (channel === 'TEXT' || channel === 'VOICE') filter.channel = channel;

      if (dateFrom || dateTo) {
        const range: Record<string, Date> = {};
        if (dateFrom && typeof dateFrom === 'string') {
          const d = new Date(dateFrom);
          if (!Number.isNaN(d.getTime())) range.$gte = d;
        }
        if (dateTo && typeof dateTo === 'string') {
          const d = new Date(dateTo);
          if (!Number.isNaN(d.getTime())) {
            d.setHours(23, 59, 59, 999);
            range.$lte = d;
          }
        }
        if (Object.keys(range).length > 0) {
          filter.lastActivityAt = range;
        }
      }

      if (search && typeof search === 'string' && search.trim()) {
        const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.$or = [
          { sessionId: { $regex: escaped, $options: 'i' } },
          { guestEmail: { $regex: escaped, $options: 'i' } },
          { guestName: { $regex: escaped, $options: 'i' } },
          { ipAddress: { $regex: escaped, $options: 'i' } },
          { flagReason: { $regex: escaped, $options: 'i' } },
          { 'messages.content': { $regex: escaped, $options: 'i' } },
        ];
      }

      const pageNum = Math.max(1, Number(page) || 1);
      const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
      const skip = (pageNum - 1) * limitNum;

      const [rawSessions, total, statsAgg] = await Promise.all([
        ChatSession.find(filter, { messages: { $slice: -2 } })
          .populate('propertyId', 'name slug city')
          .populate('hotelAccountId', 'name slug')
          .populate('guestId', 'fullName email role')
          .sort({ lastActivityAt: -1 })
          .skip(skip)
          .limit(limitNum)
          .lean(),
        ChatSession.countDocuments(filter),
        ChatSession.aggregate([
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              active: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
              flagged: { $sum: { $cond: [{ $eq: ['$status', 'FLAGGED'] }, 1, 0] } },
              resolved: { $sum: { $cond: [{ $eq: ['$status', 'RESOLVED'] }, 1, 0] } },
              voiceCount: { $sum: { $cond: [{ $eq: ['$channel', 'VOICE'] }, 1, 0] } },
              textCount: { $sum: { $cond: [{ $ne: ['$channel', 'VOICE'] }, 1, 0] } },
              totalMessages: { $sum: { $ifNull: ['$messageCount', 0] } },
            },
          },
        ]),
      ]);

      const sessions = rawSessions.map((s: any) => {
        const tail = Array.isArray(s.messages) ? s.messages : [];
        const lastMsg = tail[tail.length - 1];
        const previewRaw = lastMsg?.content || '';
        const lastMessagePreview =
          previewRaw.length > 130 ? `${previewRaw.slice(0, 130).trim()}...` : previewRaw;
        const { messages: _omitted, ...rest } = s;
        return {
          ...rest,
          channel: s.channel || 'TEXT',
          lastMessagePreview,
          lastMessageRole: lastMsg?.role || null,
        };
      });

      const stats = statsAgg[0]
        ? {
            total: statsAgg[0].total || 0,
            active: statsAgg[0].active || 0,
            flagged: statsAgg[0].flagged || 0,
            resolved: statsAgg[0].resolved || 0,
            voiceCount: statsAgg[0].voiceCount || 0,
            textCount: statsAgg[0].textCount || 0,
            totalMessages: statsAgg[0].totalMessages || 0,
          }
        : {
            total: 0,
            active: 0,
            flagged: 0,
            resolved: 0,
            voiceCount: 0,
            textCount: 0,
            totalMessages: 0,
          };

      res.status(200).json({
        success: true,
        data: {
          sessions,
          stats,
          pagination: {
            page: pageNum,
            limit: limitNum,
            total,
            totalPages: Math.ceil(total / limitNum),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin Surveillance: View full session transcript, guest identity, and citations
   */
  public static async getChatSessionById(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

      let session = null;
      if (Types.ObjectId.isValid(id)) {
        session = await ChatSession.findById(id)
          .populate('guestId', 'fullName email role')
          .populate('propertyId', 'name slug city address')
          .populate('hotelAccountId', 'name slug email')
          .lean();
      }

      if (!session) {
        session = await ChatSession.findOne({ sessionId: id })
          .populate('guestId', 'fullName email role')
          .populate('propertyId', 'name slug city address')
          .populate('hotelAccountId', 'name slug email')
          .lean();
      }

      if (!session) {
        throw new AppError('Chat session not found', 404, 'SESSION_NOT_FOUND');
      }

      res.status(200).json({
        success: true,
        data: {
          ...session,
          channel: session.channel || 'TEXT',
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin: Update chat session status (e.g. Flag or Resolve)
   */
  public static async updateChatSessionStatus(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const { status, flagReason } = req.body;

      if (!['ACTIVE', 'RESOLVED', 'FLAGGED'].includes(status)) {
        throw new AppError('Invalid chat session status', 400, 'INVALID_STATUS');
      }

      const updatePayload = {
        $set: {
          status,
          flagReason: status === 'FLAGGED' ? flagReason || 'FLAGGED_BY_ADMIN' : null,
        },
      };

      let session = null;
      if (Types.ObjectId.isValid(id)) {
        session = await ChatSession.findByIdAndUpdate(id, updatePayload, { new: true })
          .populate('guestId', 'fullName email role')
          .populate('propertyId', 'name slug city address')
          .populate('hotelAccountId', 'name slug email')
          .lean();
      }
      if (!session) {
        session = await ChatSession.findOneAndUpdate({ sessionId: id }, updatePayload, { new: true })
          .populate('guestId', 'fullName email role')
          .populate('propertyId', 'name slug city address')
          .populate('hotelAccountId', 'name slug email')
          .lean();
      }

      if (!session) {
        throw new AppError('Chat session not found', 404, 'SESSION_NOT_FOUND');
      }

      res.status(200).json({
        success: true,
        message: 'Chat session status updated successfully',
        data: {
          ...session,
          channel: session.channel || 'TEXT',
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Super Admin: Delete chat session
   */
  public static async deleteChatSession(
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (!req.user || req.user.role !== 'SUPER_ADMIN') {
        throw new AppError('Super Admin permissions required', 403, 'FORBIDDEN');
      }

      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      let session = null;
      if (Types.ObjectId.isValid(id)) {
        session = await ChatSession.findByIdAndDelete(id);
      }
      if (!session) {
        session = await ChatSession.findOneAndDelete({ sessionId: id });
      }

      res.status(200).json({
        success: true,
        message: 'Chat session deleted successfully',
      });
    } catch (error) {
      next(error);
    }
  }
}
