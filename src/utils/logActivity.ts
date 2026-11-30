import { Types } from 'mongoose';
import { ActivityLog } from '../models/ActivityLog';

interface LogActivityParams {
  tenantId?: Types.ObjectId | string;
  actorId: Types.ObjectId | string;
  actorRole: 'SUPER_ADMIN' | 'HOTEL_ADMIN';
  action: string;
  targetType: string;
  targetId: Types.ObjectId | string;
  metadata?: Record<string, any>;
}

export async function logActivity(params: LogActivityParams): Promise<void> {
  try {
    const safeParams: any = { ...params };
    if (params.actorId && Types.ObjectId.isValid(params.actorId)) {
      safeParams.actorId = new Types.ObjectId(params.actorId);
    } else {
      safeParams.actorId = new Types.ObjectId();
    }
    if (params.targetId && Types.ObjectId.isValid(params.targetId)) {
      safeParams.targetId = new Types.ObjectId(params.targetId);
    } else {
      safeParams.targetId = new Types.ObjectId();
    }
    await ActivityLog.create(safeParams);
  } catch (err) {
    console.error('[ActivityLog] Failed to write activity log:', err);
    // Don't throw — activity logging should never break the main flow
  }
}
