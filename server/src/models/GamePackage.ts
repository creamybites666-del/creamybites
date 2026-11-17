import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

const GamePackageSchema = new Schema(
  {
    game: { type: Schema.Types.ObjectId, ref: 'Game', required: true, index: true },
    version: { type: Number, required: true },
    label: { type: String, default: '', maxlength: 60 },
    notes: { type: String, default: '', maxlength: 500 },
    /** ready = validated and stored, active = currently served, retired = kept for rollback. */
    status: { type: String, enum: ['ready', 'active', 'retired'], default: 'ready' },
    entryFile: { type: String, default: null },
    htmlFiles: { type: [String], default: [] },
    fileCount: { type: Number, required: true },
    extractedBytes: { type: Number, required: true },
    archiveBytes: { type: Number, required: true },
    sha256: { type: String, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'Admin', default: null },
  },
  { timestamps: true },
);

GamePackageSchema.index({ game: 1, version: -1 }, { unique: true });

export type GamePackageT = InferSchemaType<typeof GamePackageSchema>;
export type GamePackageDoc = HydratedDocument<GamePackageT>;
export const GamePackage = model('GamePackage', GamePackageSchema);
