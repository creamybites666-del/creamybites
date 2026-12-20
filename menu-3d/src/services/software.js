// CPU rendering for browsers where WebGL2 is disabled. These are the same
// textured triangles as the normal viewer. Rasterize only in response to input.
import { Box3, Color, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

function readTexture(map) {
  if (!map?.image) return null;
  const scale = Math.min(1, 1536 / Math.max(map.image.width, map.image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(map.image.width * scale));
  canvas.height = Math.max(1, Math.round(map.image.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(map.image, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export async function readServing(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error("Dish unavailable");
  const buffer = await res.arrayBuffer();
  signal.throwIfAborted();
  const { scene } = await new GLTFLoader().parseAsync(
    buffer,
    new URL(".", url).href,
  );
  const bounds = new Box3().setFromObject(scene, true);
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const parts = [];
  const images = new Map();
  let triangleCount = 0;
  try {
    scene.traverse((mesh) => {
      if (!mesh.isMesh || signal.aborted) return;
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      geometry.translate(-center.x, -center.y, -center.z);
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const { position, normal, uv } = geometry.attributes;
      const m = mesh.material;
      const index =
        geometry.index?.array ||
        Uint32Array.from({ length: position.count }, (_, i) => i);
      triangleCount += index.length / 3;
      if (triangleCount > 600000)
        throw new Error("Model too large for the CPU viewer");
      if (m.map && !images.has(m.map.image))
        images.set(m.map.image, readTexture(m.map));
      const tex = uv && images.get(m.map?.image);
      const tint = (m.color || new Color(1, 1, 1))
        .clone()
        .convertLinearToSRGB();
      const coords = new Float32Array(position.count * 8);
      for (let i = 0; i < position.count; i++) {
        const j = i * 8;
        coords[j] = position.getX(i);
        coords[j + 1] = position.getY(i);
        coords[j + 2] = position.getZ(i);
        coords[j + 3] = normal.getX(i);
        coords[j + 4] = normal.getY(i);
        coords[j + 5] = normal.getZ(i);
        if (tex) {
          coords[j + 6] = uv.getX(i);
          coords[j + 7] = uv.getY(i);
        }
      }
      parts.push({
        coords,
        index,
        tex,
        tint,
        projection: new Float32Array(position.count * 5),
      });
      geometry.dispose();
    });
    if (!parts.length || !size.length() || !Number.isFinite(size.length()))
      throw new Error("Empty model");
    return { parts, size };
  } finally {
    scene.traverse((mesh) => {
      mesh.geometry?.dispose();
      if (mesh.material?.isMaterial) {
        for (const entry of Object.values(mesh.material)) {
          if (entry?.isTexture) {
            entry.image?.close?.();
            entry.dispose();
          }
        }
        mesh.material.dispose();
      }
    });
  }
}

function project({ coords, projection }, w, h, scale, azimuth, elevation) {
  const sn = Math.sin(azimuth),
    cs = Math.cos(azimuth);
  const se = Math.sin(elevation),
    ce = Math.cos(elevation);
  for (let i = 0, j = 0; i < coords.length; i += 8, j += 5) {
    const x = coords[i],
      y = coords[i + 1],
      z = coords[i + 2];
    const depth = x * sn + z * cs;
    projection[j] = w * 0.5 + (x * cs - z * sn) * scale;
    projection[j + 1] = h * 0.52 + (depth * se - y * ce) * scale;
    projection[j + 2] = y * se + depth * ce;
    const nx = coords[i + 3],
      ny = coords[i + 4],
      nz = coords[i + 5];
    const side = nx * cs - nz * sn,
      front = nx * sn + nz * cs;
    const key = Math.max(0, ny * 0.84 - side * 0.43 + front * 0.32);
    const rim = Math.max(0, ny * 0.62 + side * 0.46 - front * 0.63);
    projection[j + 3] = 0.64 + 0.35 * key + 0.1 * rim;
    projection[j + 4] =
      30 * Math.pow(Math.max(0, ny * 0.77 + front * 0.62 - side * 0.13), 32);
  }
}

// Barycentric texture coordinates, interpolated vertex lighting and a depth
// buffer keep the back of the plate behind the serving while it rotates.
function rasterize(
  { index, tex, tint, coords, projection: p },
  { data, width: w, height: h },
  z,
) {
  for (let k = 0; k < index.length; k += 3) {
    const a = index[k] * 5,
      b = index[k + 1] * 5,
      c = index[k + 2] * 5;
    const ax = p[a],
      ay = p[a + 1],
      bx = p[b],
      by = p[b + 1],
      cx = p[c],
      cy = p[c + 1];
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(det) < 0.001) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    const u0 = index[k] * 8 + 6,
      u1 = index[k + 1] * 8 + 6,
      u2 = index[k + 2] * 8 + 6;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const l = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det;
        const m = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det;
        const n = 1 - l - m;
        if (l < -0.00001 || m < -0.00001 || n < -0.00001) continue;
        const d = l * p[a + 2] + m * p[b + 2] + n * p[c + 2],
          offset = y * w + x;
        if (d < z[offset]) continue;
        let r = 255,
          g = 255,
          blue = 255;
        if (tex) {
          const u = coords[u0] * l + coords[u1] * m + coords[u2] * n;
          const v =
            coords[u0 + 1] * l + coords[u1 + 1] * m + coords[u2 + 1] * n;
          const pixel =
            (Math.floor((v - Math.floor(v)) * tex.height) * tex.width +
              Math.floor((u - Math.floor(u)) * tex.width)) *
            4;
          if (tex.data[pixel + 3] < 100) continue;
          r = tex.data[pixel];
          g = tex.data[pixel + 1];
          blue = tex.data[pixel + 2];
        }
        z[offset] = d;
        const light = l * p[a + 3] + m * p[b + 3] + n * p[c + 3],
          shine = l * p[a + 4] + m * p[b + 4] + n * p[c + 4];
        data[offset * 4] = r * light * tint.r + shine;
        data[offset * 4 + 1] = g * light * tint.g * 0.985 + shine;
        data[offset * 4 + 2] = blue * light * tint.b * 0.962 + shine;
        data[offset * 4 + 3] = 255;
      }
  }
}

export function createRenderer(canvas, serving) {
  const ctx = canvas.getContext("2d");
  let pixels, z;
  const { size, parts } = serving;
  return (angle, tilt, zoom, dragging) => {
    const ratio = Math.min(
      dragging ? 0.8 : 1.8,
      1160 / Math.max(1, canvas.clientWidth),
    );
    const w = Math.round(canvas.clientWidth * ratio),
      h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (!pixels || w !== canvas.width || h !== canvas.height) {
      canvas.width = w;
      canvas.height = h;
      pixels = ctx.createImageData(w, h);
      z = new Float32Array(w * h);
    }
    z.fill(-Infinity);
    pixels.data.fill(0);
    const scale =
      (zoom * Math.min(w * 0.82, h * 1.06)) /
      Math.max(Math.hypot(size.x, size.z), 1.6 * size.y);
    for (const part of parts) {
      project(part, w, h, scale, angle, tilt);
      rasterize(part, pixels, z);
    }
    ctx.putImageData(pixels, 0, 0);
  };
}
