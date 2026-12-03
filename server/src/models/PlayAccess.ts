import { Schema, model, type InferSchemaType } from 'mongoose';

const NetworkSchema = new Schema(
  {
    /** IPv4 address, or an IPv6 /64 prefix such as "2405:201:e065:5805::/64". */
    value: { type: String, required: true },
    family: { type: String, enum: ['ipv4', 'ipv6'], required: true },
    /** beacon = reported by the Wi-Fi beacon page (expires); manual = trusted by an admin (permanent). */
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
    /** Shown to customers: "Join the <wifiName> Wi-Fi to play". */
    wifiName: { type: String, default: '', maxlength: 40 },
    /** A beacon network stays trusted this long after the Wi-Fi beacon last reported it. */
    networkTtlMinutes: { type: Number, default: 60, min: 5, max: 24 * 60 },
    /**
     * Some internet providers send one connection out through several neighbouring addresses
     * (e.g. 103.174.117.135 and .144). When on, IPv4 matches the whole a.b.c.x range.
     */
    ipv4Range: { type: Boolean, default: false },
    networks: { type: [NetworkSchema], default: [] },
    counterKeyHash: { type: String, default: null, select: false },
    counterKeyCreatedAt: { type: Date, default: null },
    counterLastSeenAt: { type: Date, default: null },
  },
  { timestamps: true },
);

export type PlayAccessT = InferSchemaType<typeof PlayAccessSchema>;
export const PlayAccess = model('PlayAccess', PlayAccessSchema);
