import { audit } from '../auth.js';
import { newId } from '../crypto.js';
import { getSiteContent, saveSiteContent, type SiteContent } from '../content.js';
import { all, bool, iso, one, parseJson, run, stmt } from '../db.js';
import { badRequest, notFound, send, type Ctx } from '../http.js';
import { deleteImage, storeImage } from '../images.js';
import { BannerInput, MenuCategoryInput, MenuItemInput, objectId, ReorderInput, SiteContentUpdate } from '../validators.js';

function siteJson(site: SiteContent) {
  return {
    hero: site.hero,
    instagramUrl: site.instagramUrl,
    menuIntro: site.menuIntro,
    about: site.about,
    visit: site.visit,
    banners: [...(site.banners ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map((b) => ({ ...b, _id: b.id })),
    updatedAt: iso(site.updatedAt),
  };
}

// ---------------------------------------------------------------------------
// Site and brand content
// ---------------------------------------------------------------------------

export async function getSite(ctx: Ctx) {
  return send(ctx, { site: siteJson(await getSiteContent(ctx.db)) });
}

export async function updateSite(ctx: Ctx) {
  const input = SiteContentUpdate.parse(await ctx.body());
  const site = await getSiteContent(ctx.db);
  if (input.hero) site.hero = input.hero;
  if (input.instagramUrl !== undefined) site.instagramUrl = input.instagramUrl;
  if (input.menuIntro !== undefined) site.menuIntro = input.menuIntro;
  if (input.about) site.about = { ...site.about, story: input.about.story };
  if (input.visit) site.visit = input.visit;
  await saveSiteContent(ctx.db, site);
  await audit(ctx, 'content.update', { type: 'site' }, { sections: Object.keys(input) });
  return send(ctx, { site: siteJson(site) });
}

export async function uploadAboutImage(ctx: Ctx) {
  const site = await getSiteContent(ctx.db);
  if ((site.about?.images?.length ?? 0) >= 12) throw badRequest('You can add up to 12 brand photos.');
  const image = await storeImage(ctx, 'brand');
  site.about = { story: site.about?.story ?? '', images: [...(site.about?.images ?? []), image] };
  await saveSiteContent(ctx.db, site);
  await audit(ctx, 'content.about_image_add', { type: 'site' });
  return send(ctx, { site: siteJson(site) }, 201);
}

export async function deleteAboutImage(ctx: Ctx) {
  const index = Number(ctx.params.index);
  const site = await getSiteContent(ctx.db);
  const images = [...(site.about?.images ?? [])];
  if (!Number.isInteger(index) || index < 0 || index >= images.length) throw notFound('Image not found');
  const [removed] = images.splice(index, 1);
  site.about = { ...site.about, images };
  await saveSiteContent(ctx.db, site);
  await deleteImage(ctx, removed);
  await audit(ctx, 'content.about_image_delete', { type: 'site' });
  return send(ctx, { site: siteJson(site) });
}

function findBanner(site: SiteContent, id: string | undefined) {
  const banner = site.banners.find((b) => b.id === objectId.parse(id));
  if (!banner) throw notFound('Banner not found');
  return banner;
}

export async function createBanner(ctx: Ctx) {
  const input = BannerInput.parse(await ctx.body());
  const site = await getSiteContent(ctx.db);
  if (site.banners.length >= 10) throw badRequest('You can have up to 10 banners.');
  site.banners.push({ id: newId(), image: null, ...input });
  await saveSiteContent(ctx.db, site);
  await audit(ctx, 'content.banner_create', { type: 'banner' }, { title: input.title });
  return send(ctx, { site: siteJson(site) }, 201);
}

export async function updateBanner(ctx: Ctx) {
  const input = BannerInput.parse(await ctx.body());
  const site = await getSiteContent(ctx.db);
  const banner = findBanner(site, ctx.params.id);
  Object.assign(banner, input);
  await saveSiteContent(ctx.db, site);
  await audit(ctx, 'content.banner_update', { type: 'banner', id: banner.id });
  return send(ctx, { site: siteJson(site) });
}

export async function uploadBannerImage(ctx: Ctx) {
  const site = await getSiteContent(ctx.db);
  const banner = findBanner(site, ctx.params.id);
  const old = banner.image;
  banner.image = await storeImage(ctx, 'banners', banner.title);
  await saveSiteContent(ctx.db, site);
  await deleteImage(ctx, old);
  return send(ctx, { site: siteJson(site) });
}

export async function deleteBanner(ctx: Ctx) {
  const site = await getSiteContent(ctx.db);
  const banner = findBanner(site, ctx.params.id);
  site.banners = site.banners.filter((b) => b !== banner);
  await saveSiteContent(ctx.db, site);
  await deleteImage(ctx, banner.image);
  await audit(ctx, 'content.banner_delete', { type: 'banner', id: banner.id });
  return send(ctx, { site: siteJson(site) });
}

// ---------------------------------------------------------------------------
// Bakery menu
// ---------------------------------------------------------------------------

function categoryJson(c: Record<string, any>) {
  return {
    _id: c.id,
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    sortOrder: Number(c.sort_order ?? 0),
    active: bool(c.active),
    createdAt: iso(c.created_at),
    updatedAt: iso(c.updated_at),
  };
}

function itemJson(i: Record<string, any>) {
  return {
    _id: i.id,
    id: i.id,
    name: i.name,
    description: i.description,
    price: i.price ?? null,
    currency: i.currency,
    category: i.category_id ?? null,
    image: parseJson(i.image, null),
    featured: bool(i.featured),
    todaysSpecial: bool(i.todays_special),
    available: bool(i.available),
    sortOrder: Number(i.sort_order ?? 0),
    createdAt: iso(i.created_at),
    updatedAt: iso(i.updated_at),
  };
}

export async function getMenuAdmin(ctx: Ctx) {
  const [categories, items] = await Promise.all([
    all(ctx.db, 'SELECT * FROM menu_categories ORDER BY sort_order ASC, name ASC'),
    all(ctx.db, 'SELECT * FROM menu_items ORDER BY sort_order ASC, name ASC'),
  ]);
  return send(ctx, { categories: categories.map(categoryJson), items: items.map(itemJson) });
}

export async function createCategory(ctx: Ctx) {
  const input = MenuCategoryInput.parse(await ctx.body());
  const id = newId();
  const now = Date.now();
  await run(
    ctx.db,
    'INSERT INTO menu_categories (id, name, slug, description, sort_order, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    input.name,
    input.slug,
    input.description,
    input.sortOrder,
    input.active ? 1 : 0,
    now,
    now,
  );
  await audit(ctx, 'menu.category_create', { type: 'menuCategory', id }, { name: input.name });
  return send(ctx, { category: categoryJson((await one(ctx.db, 'SELECT * FROM menu_categories WHERE id = ?', id))!) }, 201);
}

export async function updateCategory(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const input = MenuCategoryInput.parse(await ctx.body());
  const res = await run(
    ctx.db,
    'UPDATE menu_categories SET name = ?, slug = ?, description = ?, sort_order = ?, active = ?, updated_at = ? WHERE id = ?',
    input.name,
    input.slug,
    input.description,
    input.sortOrder,
    input.active ? 1 : 0,
    Date.now(),
    id,
  );
  if (!res.meta.changes) throw notFound('Category not found');
  await audit(ctx, 'menu.category_update', { type: 'menuCategory', id });
  return send(ctx, { category: categoryJson((await one(ctx.db, 'SELECT * FROM menu_categories WHERE id = ?', id))!) });
}

export async function deleteCategory(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const cat = await one<{ name: string }>(ctx.db, 'SELECT name FROM menu_categories WHERE id = ?', id);
  if (!cat) throw notFound('Category not found');
  await ctx.db.batch([
    stmt(ctx.db, 'UPDATE menu_items SET category_id = NULL WHERE category_id = ?', id),
    stmt(ctx.db, 'DELETE FROM menu_categories WHERE id = ?', id),
  ]);
  await audit(ctx, 'menu.category_delete', { type: 'menuCategory', id }, { name: cat.name });
  return send(ctx, { deleted: true });
}

async function itemValues(ctx: Ctx) {
  const input = MenuItemInput.parse(await ctx.body());
  if (input.category && !(await one(ctx.db, 'SELECT id FROM menu_categories WHERE id = ?', input.category))) throw notFound('Category not found');
  return input;
}

export async function createItem(ctx: Ctx) {
  const input = await itemValues(ctx);
  const id = newId();
  const now = Date.now();
  await run(
    ctx.db,
    `INSERT INTO menu_items (id, name, description, price, currency, category_id, featured, todays_special, available, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.name,
    input.description,
    input.price,
    input.currency,
    input.category,
    input.featured ? 1 : 0,
    input.todaysSpecial ? 1 : 0,
    input.available ? 1 : 0,
    input.sortOrder,
    now,
    now,
  );
  await audit(ctx, 'menu.item_create', { type: 'menuItem', id }, { name: input.name });
  return send(ctx, { item: itemJson((await one(ctx.db, 'SELECT * FROM menu_items WHERE id = ?', id))!) }, 201);
}

export async function updateItem(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const input = await itemValues(ctx);
  const res = await run(
    ctx.db,
    `UPDATE menu_items SET name = ?, description = ?, price = ?, currency = ?, category_id = ?, featured = ?, todays_special = ?,
       available = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
    input.name,
    input.description,
    input.price,
    input.currency,
    input.category,
    input.featured ? 1 : 0,
    input.todaysSpecial ? 1 : 0,
    input.available ? 1 : 0,
    input.sortOrder,
    Date.now(),
    id,
  );
  if (!res.meta.changes) throw notFound('Item not found');
  await audit(ctx, 'menu.item_update', { type: 'menuItem', id });
  return send(ctx, { item: itemJson((await one(ctx.db, 'SELECT * FROM menu_items WHERE id = ?', id))!) });
}

export async function uploadItemImage(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const item = await one<Record<string, any>>(ctx.db, 'SELECT * FROM menu_items WHERE id = ?', id);
  if (!item) throw notFound('Item not found');
  const image = await storeImage(ctx, 'menu', item.name);
  await run(ctx.db, 'UPDATE menu_items SET image = ?, updated_at = ? WHERE id = ?', JSON.stringify(image), Date.now(), id);
  await deleteImage(ctx, parseJson(item.image, null));
  return send(ctx, { item: itemJson({ ...item, image: JSON.stringify(image) }) });
}

export async function deleteItem(ctx: Ctx) {
  const id = objectId.parse(ctx.params.id);
  const item = await one<Record<string, any>>(ctx.db, 'SELECT * FROM menu_items WHERE id = ?', id);
  if (!item) throw notFound('Item not found');
  await run(ctx.db, 'DELETE FROM menu_items WHERE id = ?', id);
  await deleteImage(ctx, parseJson(item.image, null));
  await audit(ctx, 'menu.item_delete', { type: 'menuItem', id }, { name: item.name });
  return send(ctx, { deleted: true });
}

export async function reorderItems(ctx: Ctx) {
  const { ids } = ReorderInput.parse(await ctx.body());
  // D1 caps queries per request (50 on Free) and bound values per query (100), so update in chunks.
  const statements = [];
  for (let start = 0; start < ids.length; start += 30) {
    const chunk = ids.slice(start, start + 30);
    const cases = chunk.map(() => 'WHEN ? THEN ?').join(' ');
    const args = chunk.flatMap((id, i) => [id, start + i]);
    statements.push(
      stmt(ctx.db, `UPDATE menu_items SET sort_order = CASE id ${cases} ELSE sort_order END WHERE id IN (${chunk.map(() => '?').join(', ')})`, ...args, ...chunk),
    );
  }
  if (statements.length) await ctx.db.batch(statements);
  await audit(ctx, 'menu.reorder', { type: 'menuItem' }, { count: ids.length });
  return send(ctx, { ok: true });
}
