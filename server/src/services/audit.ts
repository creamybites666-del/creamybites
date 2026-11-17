import type { Request } from 'express';
import { AuditLog } from '../models/Admin.js';

export async function audit(
  req: Request,
  action: string,
  target: { type?: string; id?: unknown } = {},
  details: Record<string, unknown> = {},
) {
  try {
    await AuditLog.create({
      admin: req.admin?._id ?? null,
      adminName: req.admin?.username ?? '',
      action,
      targetType: target.type ?? '',
      targetId: target.id ? String(target.id) : '',
      details,
      ip: req.ip ?? '',
    });
  } catch (err) {
    console.error('[audit] failed to write audit log', err);
  }
}
