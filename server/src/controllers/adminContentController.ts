import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { getSiteContent, MenuCategory, MenuItem } from '../models/Bakery.js';
import { badRequest, notFound } from '../middleware/errors.js';
import { audit } from '../services/audit.js';
import { deleteImage, storeImage } from '../services/imageService.js';
import {
  BannerInput,
  MenuCategoryInput,
  MenuItemInput,
  objectId,
  ReorderInput,
  SiteContentUpdate,
} from '../validators/schemas.js';

function siteJson(site: Awaited<ReturnType<typeof getSiteContent>>) {
  const o = site.toObject();
  return {
    hero: o.hero,
    instagramUrl: o.instagramUrl,
    menuIntro: o.menuIntro,
    about: o.about,
    visit: o.visit,
    banners: (o.banners ?? []).map((b: any) => ({ ...b, id: String(b._id) })).sort((a: any, b: any) => a.sortOrder - b.sortOrder),
    updatedAt: o.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Site / brand content
// ---------------------------------------------------------------------------

export async function getSite(_req: Request, res: Response) {
  res.json({ site: siteJson(await getSiteContent()) });
}

export async function updateSite(req: Request, res: Response) {
  const input = SiteContentUpdate.parse(req.body);
  const site = await getSiteContent();
  if (input.hero) site.set('hero', input.hero);
  if (input.instagramUrl !== undefined) site.instagramUrl = input.instagramUrl;
  if (input.menuIntro !== undefined) site.menuIntro = input.menuIntro;
  if (input.about) site.set('about.story', input.about.story);
  if (input.visit) site.set('visit', input.visit);
  await site.save();
  await audit(req, 'content.update', { type: 'site' }, { sections: Object.keys(input) });
  res.json({ site: siteJson(site) });
}

export async function uploadAboutImage(req: Request, res: Response) {
  if (!req.file) throw badRequest('Choose an image to upload.');
  const site = await getSiteContent();
  if ((site.about?.images?.length ?? 0) >= 12) throw badRequest('You can add up to 12 brand photos.');
  const alt = String(req.body?.alt ?? '').slice(0, 120);
  const image = await storeImage(req.file.buffer, { folder: 'brand', widths: [480, 960, 1440], alt });
  site.about!.images.push(image);
  await site.save();
  await audit(req, 'content.about_image_add', { type: 'site' });
  res.status(201).json({ site: siteJson(site) });
}

export async function deleteAboutImage(req: Request, res: Response) {
  const index = Number(req.params.index);
  const site = await getSiteContent();
  const images = site.about?.images ?? [];
  if (!Number.isInteger(index) || index < 0 || index >= images.length) throw notFound('Image not found');
  const [removed] = images.splice(index, 1);
  await site.save();
  await deleteImage(removed);
  await audit(req, 'content.about_image_delete', { type: 'site' });
  res.json({ site: siteJson(site) });
}

export async function createBanner(req: Request, res: Response) {
  const input = BannerInput.parse(req.body);
  const site = await getSiteContent();
  if (site.banners.length >= 10) throw badRequest('You can have up to 10 banners.');
  site.banners.push(input);
  await site.save();
  await audit(req, 'content.banner_create', { type: 'banner' }, { title: input.title });
  res.status(201).json({ site: siteJson(site) });
}

function findBanner(site: Awaited<ReturnType<typeof getSiteContent>>, id: string) {
  const banner = site.banners.id(objectId.parse(id));
  if (!banner) throw notFound('Banner not found');
  return banner;
}

export async function updateBanner(req: Request, res: Response) {
  const input = BannerInput.parse(req.body);
  const site = await getSiteContent();
  const banner = findBanner(site, String(req.params.id));
  banner.set(input);
  await site.save();
  await audit(req, 'content.banner_update', { type: 'banner', id: banner._id });
  res.json({ site: siteJson(site) });
}

export async function uploadBannerImage(req: Request, res: Response) {
  if (!req.file) throw badRequest('Choose an image to upload.');
  const site = await getSiteContent();
  const banner = findBanner(site, String(req.params.id));
  const old = banner.image;
  banner.image = await storeImage(req.file.buffer, { folder: 'banners', aspect: [16, 9], widths: [480, 960], alt: banner.title });
  await site.save();
  await deleteImage(old);
  res.json({ site: siteJson(site) });
}

export async function deleteBanner(req: Request, res: Response) {
  const site = await getSiteContent();
  const banner = findBanner(site, String(req.params.id));
  const image = banner.image;
  banner.deleteOne();
  await site.save();
  await deleteImage(image);
  await audit(req, 'content.banner_delete', { type: 'banner', id: req.params.id });
  res.json({ site: siteJson(site) });
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

function itemJson(i: Record<string, any>) {
  return { ...i, id: String(i._id), category: i.category ? String(i.category) : null };
}

export async function getMenuAdmin(_req: Request, res: Response) {
  const [categories, items] = await Promise.all([
    MenuCategory.find().sort({ sortOrder: 1, name: 1 }).lean(),
    MenuItem.find().sort({ sortOrder: 1, name: 1 }).lean(),
  ]);
  res.json({
    categories: categories.map((c) => ({ ...c, id: String(c._id) })),
    items: items.map(itemJson),
  });
}

export async function createCategory(req: Request, res: Response) {
  const input = MenuCategoryInput.parse(req.body);
  const cat = await MenuCategory.create(input);
  await audit(req, 'menu.category_create', { type: 'menuCategory', id: cat._id }, { name: cat.name });
  res.status(201).json({ category: { ...cat.toObject(), id: String(cat._id) } });
}

export async function updateCategory(req: Request, res: Response) {
  const input = MenuCategoryInput.parse(req.body);
  const cat = await MenuCategory.findByIdAndUpdate(objectId.parse(req.params.id), input, { returnDocument: 'after', runValidators: true });
  if (!cat) throw notFound('Category not found');
  await audit(req, 'menu.category_update', { type: 'menuCategory', id: cat._id });
  res.json({ category: { ...cat.toObject(), id: String(cat._id) } });
}

export async function deleteCategory(req: Request, res: Response) {
  const id = objectId.parse(req.params.id);
  const cat = await MenuCategory.findByIdAndDelete(id);
  if (!cat) throw notFound('Category not found');
  await MenuItem.updateMany({ category: id }, { $set: { category: null } });
  await audit(req, 'menu.category_delete', { type: 'menuCategory', id }, { name: cat.name });
  res.json({ deleted: true });
}

export async function createItem(req: Request, res: Response) {
  const input = MenuItemInput.parse(req.body);
  if (input.category && !(await MenuCategory.exists({ _id: input.category }))) throw notFound('Category not found');
  const item = await MenuItem.create(input);
  await audit(req, 'menu.item_create', { type: 'menuItem', id: item._id }, { name: item.name });
  res.status(201).json({ item: itemJson(item.toObject()) });
}

export async function updateItem(req: Request, res: Response) {
  const input = MenuItemInput.parse(req.body);
  if (input.category && !(await MenuCategory.exists({ _id: input.category }))) throw notFound('Category not found');
  const item = await MenuItem.findByIdAndUpdate(objectId.parse(req.params.id), input, { returnDocument: 'after', runValidators: true });
  if (!item) throw notFound('Item not found');
  await audit(req, 'menu.item_update', { type: 'menuItem', id: item._id });
  res.json({ item: itemJson(item.toObject()) });
}

export async function uploadItemImage(req: Request, res: Response) {
  if (!req.file) throw badRequest('Choose an image to upload.');
  const item = await MenuItem.findById(objectId.parse(req.params.id));
  if (!item) throw notFound('Item not found');
  const old = item.image;
  item.image = await storeImage(req.file.buffer, { folder: 'menu', aspect: [1, 1], widths: [240, 480, 720], alt: item.name });
  await item.save();
  await deleteImage(old);
  res.json({ item: itemJson(item.toObject()) });
}

export async function deleteItem(req: Request, res: Response) {
  const item = await MenuItem.findByIdAndDelete(objectId.parse(req.params.id));
  if (!item) throw notFound('Item not found');
  await deleteImage(item.image);
  await audit(req, 'menu.item_delete', { type: 'menuItem', id: item._id }, { name: item.name });
  res.json({ deleted: true });
}

export async function reorderItems(req: Request, res: Response) {
  const { ids } = ReorderInput.parse(req.body);
  await MenuItem.bulkWrite(
    ids.map((id, index) => ({
      updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { sortOrder: index } } },
    })),
  );
  await audit(req, 'menu.reorder', { type: 'menuItem' }, { count: ids.length });
  res.json({ ok: true });
}
