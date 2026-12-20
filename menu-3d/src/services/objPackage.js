import { LoadingManager, MeshStandardMaterial } from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

// Only use files from this ZIP, even when the MTL contains a URL.
export async function convertObj(zip, name) {
  const text = (file) => new TextDecoder().decode(zip.read(file));
  const source = text(zip.model);
  const materials = zip.listing.filter((f) => /\.mtl$/i.test(f.path));
  if (materials.length !== 1)
    throw Error("Include one matching MTL file with the OBJ and its textures.");
  const library = source.match(/^\s*mtllib[ \t]+(.+)$/im)?.[1]?.trim();
  const mtl = library ? zip.find(library) : materials[0];
  const manager = new LoadingManager();
  const urls = new Map(),
    textures = new Set(),
    converted = new Map();
  let failed = false,
    loaded;
  const ready = new Promise((resolve) => {
    loaded = resolve;
  });
  manager.onLoad = loaded;
  manager.onError = () => {
    failed = true;
  };
  manager.setURLModifier((path) => {
    const file = zip.find(path, mtl.path);
    if (!/\.(png|webp|jpe?g)$/i.test(file.path))
      throw Error("Use PNG, JPEG or WebP textures.");
    if (!urls.has(file))
      urls.set(file, URL.createObjectURL(new Blob([zip.read(file)])));
    return urls.get(file);
  });
  let root;
  try {
    const creator = new MTLLoader(manager).parse(text(mtl), "");
    const names = Object.keys(creator.materialsInfo);
    if (!names.length) throw Error("The MTL has no materials.");
    for (const match of source.matchAll(/^\s*usemtl[ \t]+(.+)$/gim)) {
      if (!names.includes(match[1].trim()))
        throw Error("The MTL is missing material “" + match[1].trim() + "”.");
    }
    root = new OBJLoader(manager).setMaterials(creator).parse(source);
    function pbr(mat) {
      if (!mat.name && names.length === 1) mat = creator.create(names[0]);
      if (!mat.name) throw Error("Assign a material to each OBJ mesh.");
      if (converted.has(mat)) return converted.get(mat);
      for (const prop of Object.values(mat))
        if (prop?.isTexture) textures.add(prop);
      const m = new MeshStandardMaterial({
        name: mat.name,
        color: mat.color,
        map: mat.map,
        normalMap: mat.normalMap,
        emissive: mat.emissive,
        emissiveMap: mat.emissiveMap,
        transparent: mat.transparent,
        opacity: mat.opacity,
        side: mat.side,
        roughness: 0.8,
        metalness: 0,
      });
      converted.set(mat, m);
      return m;
    }
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.material = Array.isArray(obj.material)
        ? obj.material.map(pbr)
        : pbr(obj.material);
      if (
        [].concat(obj.material).some((m) => m.map) &&
        !obj.geometry.attributes.uv
      )
        throw Error("The OBJ needs UV coordinates to place its textures.");
    });
    if (urls.size) await ready;
    if (failed) throw Error("An OBJ texture could not be decoded.");
    const binary = await new GLTFExporter().parseAsync(root, {
      binary: true,
      maxTextureSize: 4096,
    });
    const file = new File([binary], name, { type: "model/gltf-binary" });
    return {
      file,
      source: zip.model.path.split("/").pop(),
      textures: urls.size,
      unitless: true,
    };
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    root?.traverse((o) => o.geometry?.dispose());
    for (const [mat, pbr] of converted) {
      mat.dispose();
      pbr.dispose();
    }
    for (const texture of textures) texture.dispose();
  }
}
