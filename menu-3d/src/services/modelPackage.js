// Resolve resources entirely inside the archive. Never fetch model-supplied URLs.
import { unzipSync } from "three/addons/libs/fflate.module.js";

const limit = 50 * 1024 ** 2;
const decode = (bytes) => new TextDecoder().decode(bytes);
const align = (n) => Math.ceil(n / 4) * 4;
const fileName = (path) => path.split("/").pop();
const mime = "model/gltf-binary";
function normalize(path) {
  path = path.replaceAll("\\", "/").normalize("NFC");
  if (!path || /^\/|:|[\x00-\x1f]/.test(path))
    throw Error("Only local files inside the ZIP are supported.");
  const out = [];
  for (const piece of path.split("/")) {
    if (piece === "." || !piece) continue;
    if (piece === "..") {
      if (!out.length) throw Error("A file path points outside the ZIP.");
      out.pop();
    } else out.push(piece);
  }
  return out.join("/");
}
function archive(bytes) {
  const paths = new Map();
  let total = 0,
    count = 0;
  if (bytes.length < 22 || bytes[0] !== 80 || bytes[1] !== 75)
    throw Error("Choose a valid ZIP archive.");
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize, size, compression }) => {
      if (++count > 256) throw Error("Keep the ZIP to 256 entries or fewer.");
      if (/(^|[\\/])(__MACOSX|\._[^/]*)([\\/]|$)|[\\/]$/.test(name))
        return false;
      const path = normalize(name);
      if (!/\.(glb|gltf|bin|obj|mtl|png|jpe?g|webp)$/i.test(path)) return false;
      if (
        !Number.isSafeInteger(originalSize) ||
        originalSize < 0 ||
        (!compression && size !== originalSize) ||
        (total += originalSize) > 2 * limit
      )
        throw Error("The extracted model package must be under 100 MB.");
      const key = path.toLowerCase();
      if (paths.has(key)) throw Error("Duplicate ZIP path “" + path + "”.");
      paths.set(key, { path, name, originalSize });
      return true;
    },
  });
  const listing = Array.from(paths.values());
  const models = listing.filter((f) => /\.(glb|gltf|obj)$/i.test(f.path));
  if (models.length !== 1)
    throw Error("Include exactly one GLB, glTF or OBJ model in the ZIP.");
  function read(entry) {
    const data = files[entry.name];
    if (!data || !data.length || data.length !== entry.originalSize)
      throw Error("Empty or incomplete file “" + entry.path + "”.");
    return data;
  }
  function find(uri, relativeTo = models[0].path) {
    let name;
    try {
      name = decodeURIComponent(uri);
    } catch {
      name = uri;
    }
    if (/^[\\/]|:/.test(name))
      throw Error("Remove external links and include all textures in the ZIP.");
    const path = normalize(
      relativeTo.slice(0, relativeTo.lastIndexOf("/") + 1) + name,
    );
    const entry = paths.get(path.toLowerCase());
    if (!entry)
      throw Error(
        "Missing “" +
          path +
          "”. Keep the original file names and folders in the ZIP.",
      );
    return entry;
  }
  return { model: models[0], listing, find, read };
}
function glbParts(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const word = (offset) => view.getUint32(offset, true);
  if (
    bytes.length < 20 ||
    word(0) !== 0x46546c67 ||
    word(4) !== 2 ||
    word(8) !== bytes.length ||
    word(16) !== 0x4e4f534a
  )
    throw Error("Invalid GLB 2.0 file.");
  const end = 20 + word(12);
  const doc = JSON.parse(decode(bytes.subarray(20, end)));
  if (end === bytes.length) return { doc };
  if (
    end + 8 > bytes.length ||
    word(end + 4) !== 0x004e4942 ||
    end + 8 + word(end) !== bytes.length
  )
    throw Error("Invalid binary chunk.");
  return { doc, bin: bytes.subarray(end + 8) };
}
function resource(uri, zip) {
  if (/^data:/i.test(uri)) {
    const idx = uri.indexOf(",");
    if (idx === -1 || !/;base64$/i.test(uri.slice(0, idx)))
      throw Error("Use base64 data or a local file.");
    return Uint8Array.from(atob(uri.slice(idx + 1)), (c) => c.charCodeAt(0));
  }
  return zip.read(zip.find(uri));
}
function imageType(bytes) {
  if (bytes[0] === 137 && decode(bytes.subarray(1, 4)) === "PNG")
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    return "image/jpeg";
  if (
    decode(bytes.subarray(0, 4)) === "RIFF" &&
    decode(bytes.subarray(8, 12)) === "WEBP"
  )
    return "image/webp";
  throw Error("Use valid PNG, JPEG or WebP textures.");
}
function build(doc, parts, byteLength, name) {
  doc.buffers = [{ byteLength }];
  const json = new TextEncoder().encode(JSON.stringify(doc)),
    length = align(json.length);
  const size = 28 + length + align(byteLength);
  if (size > limit)
    throw Error(
      "The packed GLB exceeds 50 MB. Reduce the mesh or texture sizes.",
    );
  const header = new Uint8Array(28 + length);
  const view = new DataView(header.buffer);
  const write = (offset, n) => view.setUint32(offset, n, true);
  write(0, 0x46546c67);
  write(4, 2);
  write(8, size);
  write(12, length);
  write(16, 0x4e4f534a);
  header.fill(32, 20, 20 + length);
  header.set(json, 20);
  write(20 + length, align(byteLength));
  write(24 + length, 0x004e4942);
  return new File(
    [header, ...parts, new Uint8Array(align(byteLength) - byteLength)],
    name,
    { type: mime },
  );
}
// Repack buffers without re-encoding textures or changing PBR materials or UVs.
function pack({ doc, bin }, zip, name) {
  if (
    doc?.asset?.version !== "2.0" ||
    !doc.buffers?.length ||
    !doc.bufferViews?.length
  )
    throw Error("Export a glTF 2.0 model with geometry.");
  const parts = [];
  let length = 0;
  function append(bytes) {
    if (!bytes?.length || length + bytes.length > limit)
      throw Error("Invalid or oversized model resource.");
    const offset = align(length);
    parts.push(new Uint8Array(offset - length), bytes);
    length = offset + bytes.length;
    return offset;
  }
  const offsets = doc.buffers.map((buf, i) => {
    const bytes =
      buf.uri != null ? resource(buf.uri, zip) : i === 0 ? bin : null;
    if (
      !bytes ||
      !Number.isSafeInteger(buf.byteLength) ||
      buf.byteLength < 1 ||
      buf.byteLength > bytes.length
    )
      throw Error("Missing or incomplete geometry buffer.");
    return append(bytes.subarray(0, buf.byteLength));
  });
  function move(view) {
    const start = view.byteOffset ?? 0;
    const i = view.buffer;
    if (
      !Number.isSafeInteger(i) ||
      offsets[i] == null ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !Number.isSafeInteger(view.byteLength) ||
      view.byteLength <= 0 ||
      start + view.byteLength > doc.buffers[i].byteLength
    )
      throw Error("Model contains an invalid buffer range.");
    view.byteOffset = start + offsets[i];
    view.buffer = 0;
  }
  for (const view of doc.bufferViews) {
    move(view);
    if (view.extensions?.EXT_meshopt_compression)
      move(view.extensions.EXT_meshopt_compression);
  }
  for (const image of doc.images || []) {
    if (image.uri != null) {
      const bytes = resource(image.uri, zip);
      image.mimeType = imageType(bytes);
      image.bufferView = doc.bufferViews.length;
      doc.bufferViews.push({
        buffer: 0,
        byteOffset: append(bytes),
        byteLength: bytes.length,
      });
      delete image.uri;
    } else if (
      !Number.isInteger(image.bufferView) ||
      !doc.bufferViews[image.bufferView]
    )
      throw Error("The model has a missing texture.");
  }
  return build(doc, parts, length, name);
}
export async function unpackModel(file) {
  if (!file.size || file.size > limit)
    throw Error("Choose a non-empty ZIP up to 50 MB.");
  const zip = archive(new Uint8Array(await file.arrayBuffer()));
  const path = zip.model.path;
  const name = fileName(path).replace(/\.[^.]+$/, ".glb");
  if (/\.obj$/i.test(path)) {
    const { convertObj } = await import("./objPackage.js");
    return convertObj(zip, name);
  }
  const raw = zip.read(zip.model);
  const parts = /\.glb$/i.test(path)
    ? glbParts(raw)
    : { doc: JSON.parse(decode(raw)) };
  const packed = pack(parts, zip, name);
  return {
    file: packed,
    textures: parts.doc.images?.length || 0,
    source: fileName(path),
  };
}
// The outer transform scales the entire scene without rewriting skeletons,
// existing animation targets or texture mappings.
export async function scaleModel(file, ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0)
    throw Error("Enter the plated width in centimetres.");
  const { doc, bin } = glbParts(new Uint8Array(await file.arrayBuffer()));
  const scene = doc.scenes[doc.scene ?? 0];
  const root = {
    name: "Serving size",
    scale: [ratio, ratio, ratio],
    children: scene.nodes,
  };
  scene.nodes = [doc.nodes.push(root) - 1];
  return build(doc, [bin], bin.length, file.name);
}
