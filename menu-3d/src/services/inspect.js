import { Box3, Vector3, LoadingManager } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";
import { USDCParser } from "three/addons/loaders/usd/USDCParser.js";
import { USDAParser } from "three/addons/loaders/usd/USDAParser.js";
import { cm } from "./scale.js";
const types = {
  glb: "model/gltf-binary",
  usdz: "model/vnd.usdz+zip",
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};
const decode = (b) => new TextDecoder().decode(b);
export async function inspect(file, kind) {
  if (kind === "glb" && /\.zip$/i.test(file.name)) {
    const { unpackModel } = await import("./modelPackage.js");
    const packed = await unpackModel(file);
    const info = await inspect(packed.file, "glb");
    return { ...packed, ...info };
  }
  const ext = file.name
    .split(".")
    .pop()
    .toLowerCase()
    .replace(/^jpeg$/, "jpg");
  const mime = types[ext],
    image = kind === "image";
  if (!mime || (image ? !mime.startsWith("image/") : ext !== kind))
    throw Error("Choose a valid " + kind + " file.");
  if (file.size > (image ? 5 : 50) * 1024 ** 2 || !file.size)
    throw Error("File is empty or exceeds " + (image ? 5 : 50) + " MB.");
  if (
    file.type &&
    file.type !== mime &&
    !(
      kind === "usdz" &&
      ["application/zip", "model/usd", "application/octet-stream"].includes(
        file.type,
      )
    ) &&
    !(kind === "glb" && file.type === "application/octet-stream")
  )
    throw Error("File type does not match its extension.");
  const buffer = await file.arrayBuffer(),
    v = new DataView(buffer),
    raw = new Uint8Array(buffer);
  if (image) {
    const valid = {
      png: v.getUint32(0) === 0x89504e47,
      jpg: v.getUint16(0) === 0xffd8,
      webp:
        decode(raw.slice(0, 4)) === "RIFF" &&
        decode(raw.slice(8, 12)) === "WEBP",
    };
    if (!valid[ext]) throw Error("Invalid image signature.");
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return { file, mime, ext };
  }
  const manager = new LoadingManager().setURLModifier((url) => {
    if (!/^(blob:|data:)/.test(url))
      throw Error("Embed all resources in the model.");
    return url;
  });
  let textureError = false;
  manager.onError = () => {
    textureError = true;
  };
  let scene,
    unit = 1;
  if (kind === "glb") {
    if (
      v.getUint32(0, true) !== 0x46546c67 ||
      v.getUint32(4, true) !== 2 ||
      v.getUint32(8, true) !== file.size
    )
      throw Error("Invalid GLB 2.0 header.");
    const json = JSON.parse(
      decode(raw.subarray(20, 20 + v.getUint32(12, true))),
    );
    if (
      [...(json.images || []), ...(json.buffers || [])].some(
        (entry) => entry.uri != null && !/^data:/i.test(entry.uri),
      )
    )
      throw Error("Include the model and its linked files in a ZIP.");
    scene = (await new GLTFLoader(manager).parseAsync(buffer, "")).scene;
  } else {
    if (v.getUint32(0, true) !== 0x04034b50)
      throw Error("Invalid USDZ archive.");
    let off = 0,
      root;
    while (off + 30 <= file.size && v.getUint32(off, true) === 0x04034b50) {
      const len = v.getUint32(off + 18, true),
        start =
          off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      if (
        v.getUint16(off + 8, true) !== 0 ||
        start % 64 ||
        !len ||
        start + len > file.size
      )
        throw Error("Re-export an uncompressed, aligned USDZ.");
      if (!off) root = raw.slice(start, start + len);
      off = start + len;
    }
    const binary = decode(root.slice(0, 8)) === "PXR-USDC";
    const parsed = binary
      ? new USDCParser().parseData(root.buffer)
      : new USDAParser().parseData(decode(root));
    unit = Number(parsed.specsByPath["/"]?.fields?.metersPerUnit ?? 0.01);
    scene = new USDLoader(manager).parse(buffer);
  }
  const size = cm(
    new Box3()
      .setFromObject(scene, true)
      .getSize(new Vector3())
      .multiplyScalar(unit),
  );
  scene.traverse((o) => {
    o.geometry?.dispose();
    for (const mat of [].concat(o.material || [])) {
      for (const prop of Object.values(mat))
        if (prop?.isTexture) prop.dispose();
      mat.dispose();
    }
  });
  if (textureError)
    throw Error(
      "A linked texture could not be decoded. Check the model and its images.",
    );
  if (size.some((n) => !Number.isFinite(n) || n <= 0))
    throw Error("No measurable 3D geometry found.");
  return { file, mime, ext, size };
}
