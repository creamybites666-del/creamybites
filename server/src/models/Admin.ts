import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const AdminSchema = new Schema(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 40 },
    displayName: { type: String, default: '', maxlength: 60 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['owner', 'editor'], default: 'owner' },
    lastLoginAt: { type: Date, default: null },
    failedAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true },
);

export type AdminT = InferSchemaType<typeof AdminSchema>;
export type AdminDoc = HydratedDocument<AdminT>;
export const Admin = model('Admin', AdminSchema);

const AdminSessionSchema = new Schema(
  {
    admin: { type: Schema.Types.ObjectId, ref: 'Admin', required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    userAgent: { type: String, default: '', maxlength: 300 },
  },
  { timestamps: true },
);
AdminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AdminSession = model('AdminSession', AdminSessionSchema);

const AuditLogSchema = new Schema(
  {
    admin: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
    adminName: { type: String, default: '' },
    action: { type: String, required: true },
    targetType: { type: String, default: '' },
    targetId: { type: String, default: '' },
    details: { type: Schema.Types.Mixed, default: {} },
    ip: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
AuditLogSchema.index({ createdAt: -1 });

export const AuditLog = model('AuditLog', AuditLogSchema);
