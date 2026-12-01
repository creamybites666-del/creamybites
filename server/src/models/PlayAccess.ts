import { Schema, model, type InferSchemaType } from 'mongoose';

const NetworkSchema = new Schema(
  {
    /** IPv4 address, or an IPv6 /64 prefix such as "2405:201:e065:5805::/64". */
    value: { type: String, required: true },
    family: { type: String, enum: ['ipv4', 'ipv6'], required: true },
    /** beacon = reported by the counter screen (expires); manual = trusted by an admin (permanent). */
    source: { type: String, enum: ['beacon', 'manual'], required: true },
    label: { type: String, default: '', maxlength: 60 },
    lastSeenAt: { type: Date, default: () => new Date() },
  },
  { _id: true, timestamps: { createdAt: true, updatedAt: false } },
);

/** Singleton (key = "play"): café-only play settings. */
const PlayAccessSchema = new Schema(
  {
    key: { type: String, default: 'play', unique: true },
    /** Off by default: games can be played anywhere until an admin switches this on. */
    cafeOnly: { type: Boolean, default: false },
    wifiEnabled: { type: Boolean, default: true },
    // Wi-Fi is the main way in; counter QR codes are an optional backup for mobile-data customers.
    qrEnabled: { type: Boolean, default: false },
    /** Shown to customers: "Join the <wifiName> Wi-Fi to play". */
    wifiName: { type: String, default: '', maxlength: 40 },
    /** How long a QR Play Pass lasts. */
    passMinutes: { type: Number, default: 180, min: 15, max: 24 * 60 },
    /** A beacon network stays trusted this long after the counter screen last reported it. */
    networkTtlMinutes: { type: Number, default: 60, min: 5, max: 24 * 60 },
    networks: { type: [NetworkSchema], default: [] },
    counterKeyHash: { type: String, default: null, select: false },
    counterKeyCreatedAt: { type: Date, default: null },
    counterLastSeenAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type PlayAccessT = InferSchemaType<typeof PlayAccessSchema>;
export const PlayAccess = model('PlayAccess', PlayAccessSchema);
