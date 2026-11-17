import { Schema, model, type InferSchemaType } from 'mongoose';
import { ImageSchema } from './shared.js';

const MenuCategorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 50 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    description: { type: String, default: '', maxlength: 200 },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
export type MenuCategoryT = InferSchemaType<typeof MenuCategorySchema>;
export const MenuCategory = model('MenuCategory', MenuCategorySchema);

const MenuItemSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 300 },
    /** Price in major currency units (e.g. rupees). null = not shown. */
    price: { type: Number, default: null, min: 0 },
    currency: { type: String, default: 'INR', maxlength: 3 },
    category: { type: Schema.Types.ObjectId, ref: 'MenuCategory', default: null },
    image: { type: ImageSchema, default: null },
    featured: { type: Boolean, default: false },
    todaysSpecial: { type: Boolean, default: false },
    available: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
MenuItemSchema.index({ category: 1, sortOrder: 1 });
export type MenuItemT = InferSchemaType<typeof MenuItemSchema>;
export const MenuItem = model('MenuItem', MenuItemSchema);

const BannerSchema = new Schema({
  title: { type: String, required: true, maxlength: 60 },
  text: { type: String, default: '', maxlength: 160 },
  image: { type: ImageSchema, default: null },
  /** Internal path only (e.g. /menu). External links are not allowed in banners. */
  linkPath: { type: String, default: '' },
  linkLabel: { type: String, default: '', maxlength: 30 },
  active: { type: Boolean, default: true },
  sortOrder: { type: Number, default: 0 },
});

const HoursSchema = new Schema({ label: { type: String, maxlength: 40 }, value: { type: String, maxlength: 60 } }, { _id: false });

/** Singleton document (key = "site") for owner-managed brand and homepage content. */
const SiteContentSchema = new Schema(
  {
    key: { type: String, default: 'site', unique: true },
    hero: {
      heading: { type: String, default: 'Welcome to Creamy Bites!', maxlength: 60 },
      subheading: { type: String, default: 'Grab a snack, pick a game and have some fun!', maxlength: 120 },
    },
    banners: { type: [BannerSchema], default: [] },
    instagramUrl: { type: String, default: 'https://www.instagram.com/creamy_bites_s/' },
    menuIntro: { type: String, default: '', maxlength: 400 },
    about: {
      story: { type: String, default: '', maxlength: 5000 },
      images: { type: [ImageSchema], default: [] },
    },
    visit: {
      address: { type: String, default: '', maxlength: 300 },
      /** Free-text location used for the embedded map (address or "lat,lng"). */
      mapQuery: { type: String, default: '', maxlength: 200 },
      directionsUrl: { type: String, default: '', maxlength: 500 },
      hours: { type: [HoursSchema], default: [] },
      phone: { type: String, default: '', maxlength: 30 },
      whatsapp: { type: String, default: '', maxlength: 30 },
      email: { type: String, default: '', maxlength: 120 },
    },
  },
  { timestamps: true },
);
export type SiteContentT = InferSchemaType<typeof SiteContentSchema>;
export const SiteContent = model('SiteContent', SiteContentSchema);

export async function getSiteContent() {
  const doc = await SiteContent.findOneAndUpdate(
    { key: 'site' },
    { $setOnInsert: { key: 'site' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  return doc!;
}
