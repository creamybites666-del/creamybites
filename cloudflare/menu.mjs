import initial from "../menu-3d/src/dishes.json" with { type: "json" };

const types = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  glb: "model/gltf-binary",
  usdz: "model/vnd.usdz+zip",
};
const media =
  /^\/menu\/media\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(glb|usdz|webp|jpg|png)$/;
const MEDIA = "/menu/media/";
const mediaKey = (path) => path.slice(MEDIA.length);
const fields = ["image_url", "model_glb_url", "model_usdz_url"];
const sizes = ["width_cm", "height_cm", "depth_cm"];
class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const json = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
async function read(env) {
  const row = await env.DB?.prepare(
    "SELECT revision, content FROM menus WHERE id=1",
  ).first();
  if (row) return { revision: row.revision, ...JSON.parse(row.content) };
  return {
    revision: 0,
    categories: initial.categories.map((c, i) => ({
      ...c,
      display_order: i,
      is_active: true,
    })),
    items: initial.items.map((i) => ({ ...i, is_available: true })),
  };
}
function published(menu) {
  const categories = menu.categories.filter((c) => c.is_active);
  const enabled = new Set(categories.map((c) => c.id));
  return {
    categories,
    items: menu.items.filter(
      (i) => i.is_available && enabled.has(i.category_id),
    ),
    sample: menu.revision === 0,
  };
}
function references(menu, path) {
  return [...menu.items, ...menu.categories].some((row) =>
    fields.some((key) => row[key] === path),
  );
}
function number(value, min, max) {
  if (
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    Math.abs(value * 100 - Math.round(value * 100)) > 1e-5
  )
    throw new Problem("Check the price, order and measurements.");
  return value;
}
function flag(value) {
  if (typeof value !== "boolean")
    throw new Problem("Choose a valid visibility setting.");
  return value;
}
async function update(env, input) {
  const menu = await read(env);
  const { revision, table, id, values } = input;
  const conflict = new Problem(
    "This menu changed in another window. Refresh the dashboard and try again.",
    409,
  );
  if (revision !== menu.revision) throw conflict;
  const food = table === "food_items";
  if (!food && table !== "categories")
    throw new Problem("Unknown menu section.");
  const list = food ? menu.items : menu.categories;
  const existing = list.find((row) => row.id === id);
  if (id && !existing) throw new Problem("Item no longer exists.", 404);
  const row = existing ? { ...existing } : { id: crypto.randomUUID() };
  if (values === null) {
    if (!existing) throw new Problem("Select an item to remove.");
    if (!food && menu.items.some((i) => i.category_id === id))
      throw new Problem("Move the dishes to another category first.");
    list.splice(list.indexOf(existing), 1);
  } else {
    if (!values || typeof values !== "object")
      throw new Problem("Missing product details.");
    const name = values.name ?? row.name;
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > (food ? 100 : 60)
    )
      throw new Problem("Enter a valid name.");
    row.name = name.trim();
    if (food) {
      row.is_available = flag(values.is_available ?? row.is_available);
      row.category_id = values.category_id ?? row.category_id;
      if (!menu.categories.some((c) => c.id === row.category_id))
        throw new Problem("Choose an existing category.");
      if (!existing || "price" in values)
        row.price = number(values.price, 0.01, 99999999.99);
      if (values.model_glb_url) {
        delete row.android_glb_url;
        row.model_usdz_url = null;
        for (const key of sizes) row[key] = number(values[key], 0.01, 99999.99);
      } else if (sizes.some((k) => k in values && values[k] !== row[k]))
        throw new Problem("Select the 3D model again to change its size.");
    } else {
      row.is_active = flag(values.is_active ?? row.is_active);
      row.display_order = number(
        values.display_order ?? row.display_order,
        0,
        2147483647,
      );
      if (!Number.isInteger(row.display_order))
        throw new Problem("Choose a whole number for display order.");
    }
    for (const key of food ? fields : ["image_url"]) {
      if (!(key in values)) continue;
      const path = values[key];
      if (key === "model_usdz_url" && path === null) {
        row[key] = null;
        continue;
      }
      const ext = typeof path === "string" && media.exec(path)?.[1];
      const allowed =
        key === "image_url"
          ? ["png", "webp", "jpg"]
          : [key === "model_glb_url" ? "glb" : "usdz"];
      if (!allowed.includes(ext) || !(await env.BUCKET.head(mediaKey(path))))
        throw new Problem("Missing or invalid uploaded file.");
      if (key === "image_url") delete row.tile;
      row[key] = path;
    }
    if (
      food &&
      ((!row.image_url && row.tile == null) ||
        (!existing && !row.model_glb_url))
    )
      throw new Problem("Add a photo and 3D model.");
    if (existing) list[list.indexOf(existing)] = row;
    else list.push(row);
    menu.categories.sort(
      (a, b) =>
        a.display_order - b.display_order || a.name.localeCompare(b.name),
    );
  }
  const content = JSON.stringify({
    categories: menu.categories,
    items: menu.items,
  });
  if (new TextEncoder().encode(content).length > 1500000)
    throw new Problem("Menu storage is full.", 413);
  const saved =
    revision === 0
      ? await env.DB.prepare(
          "INSERT OR IGNORE INTO menus (id,revision,content) VALUES (1,1,?)",
        )
          .bind(content)
          .run()
      : await env.DB.prepare(
          "UPDATE menus SET revision=revision+1, content=? WHERE id=1 AND revision=?",
        )
          .bind(content, revision)
          .run();
  if (!saved.meta.changes) throw conflict;
  // Cleanup only after a successful commit. Never delete shared or bundled assets.
  for (const key of fields) {
    const url = existing?.[key];
    if (media.test(url) && !references(menu, url))
      await env.BUCKET?.delete(mediaKey(url)).catch(() => {});
  }
  return json({ id: row.id, revision: revision + 1 });
}
async function putFile(request, env) {
  const mime = request.headers.get("Content-Type");
  const ext = Object.keys(types).find((e) => types[e] === mime);
  if (!ext) throw new Problem("Unsupported file type.", 415);
  const size = Number(request.headers.get("Content-Length"));
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > (mime.startsWith("image/") ? 5 : 50) * 1024 ** 2 ||
    !request.body
  )
    throw new Problem("File is empty or exceeds the upload limit.", 413);
  const key = crypto.randomUUID() + "." + ext;
  await env.BUCKET.put(key, request.body, {
    httpMetadata: { contentType: mime },
  });
  return json({ path: MEDIA + key, url: MEDIA + key }, 201);
}
async function getFile(request, env, path, signedIn) {
  const menu = await read(env);
  const visible = references(published(menu), path);
  if (!visible && (!signedIn || !references(menu, path)))
    throw new Problem("File not found.", 404);
  const key = mediaKey(path);
  const head = await env.BUCKET.head(key);
  if (!head) throw new Problem("File not found.", 404);
  const headers = new Headers({
    "Content-Type": types[media.exec(path)[1]],
    "Cache-Control": visible ? "public, max-age=300" : "private, no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Access-Control-Allow-Origin": "*",
    ETag: head.httpEtag,
  });
  const range = request.headers.get("range");
  let offset = 0,
    end = head.size - 1;
  if (range) {
    const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (parts && (parts[1] || parts[2])) {
      offset = parts[1]
        ? Number(parts[1])
        : Math.max(0, head.size - Number(parts[2]));
      if (parts[1] && parts[2]) end = Math.min(end, Number(parts[2]));
    } else offset = head.size;
    if (offset > end)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */" + head.size },
      });
    headers.set(
      "Content-Range",
      "bytes " + offset + "-" + end + "/" + head.size,
    );
  }
  const length = end - offset + 1;
  headers.set("Content-Length", String(length));
  const object =
    request.method === "HEAD"
      ? null
      : await env.BUCKET.get(key, { range: { offset, length } });
  return new Response(object?.body ?? null, {
    headers,
    status: range ? 206 : 200,
  });
}
export { Problem, json, read, published, update, references, media, mediaKey, putFile, getFile };
