// Burger Tower (web) - JavaScript port of Source/BurgerTower/*/Core.
// Same rules, procedural food meshes and watertight slicing as the Unreal version.
// Coordinates: Z up, centimetres. Triangle (a,b,c) faces Cross(b-a, c-a).
(function (global) {
  'use strict';
  const TWO_PI = Math.PI * 2;
  const BASE_HALF = 50;

  // ---------------------------------------------------------------- helpers
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerpV = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
  const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const hex = (h) => [s2l(((h >> 16) & 255) / 255), s2l(((h >> 8) & 255) / 255), s2l((h & 255) / 255)];
  const mix = (a, b, t) => { t = clamp01(t); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };
  const scale = (c, s) => [c[0] * s, c[1] * s, c[2] * s];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (v, fb) => { const l = Math.hypot(v[0], v[1], v[2]); return l > 1e-8 ? [v[0] / l, v[1] / l, v[2] / l] : (fb || [0, 0, 1]); };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

  const Palette = {
    PrimaryPink: 0xF5A6C8, LightPink: 0xFFD6E7, DeepPink: 0xE879AD, Cream: 0xFFF4E8,
    BurgerBun: 0xD99A50, CheeseYellow: 0xFFC94A, LettuceGreen: 0x78B85A, TomatoRed: 0xE65D55, White: 0xFFFFFF,
  };

  class Rng {
    constructor(seed) { this.s = (seed >>> 0) || 0x9E3779B9; }
    u32() { let s = this.s; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.s = s; return s; }
    f() { return (this.u32() >>> 8) / 16777216; }
    range(a, b) { return a + (b - a) * this.f(); }
    int(a, b) { return a + (this.u32() % (b - a + 1)); }
  }

  // ---------------------------------------------------------------- mesh kernel
  class Section {
    constructor(base, cap, rough) {
      this.P = []; this.N = []; this.C = []; this.I = [];
      this.base = base || [1, 1, 1]; this.cap = cap || this.base; this.rough = rough == null ? 0.6 : rough;
    }
    get nv() { return this.P.length / 3; }
    vert(p, n, c) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2]); return this.nv - 1; }
    tri(a, b, c) { this.I.push(a, b, c); }
    pos(i) { return [this.P[i * 3], this.P[i * 3 + 1], this.P[i * 3 + 2]]; }
    style() { return new Section(this.base, this.cap, this.rough); }
    empty() { return this.I.length === 0; }
  }

  const qk = (x, y, z) => Math.round(x * 1024) + ',' + Math.round(y * 1024) + ',' + Math.round(z * 1024);

  function smoothNormals(s) {
    const ids = new Map(); const id = new Int32Array(s.nv); let next = 0;
    for (let i = 0; i < s.nv; i++) {
      const k = qk(s.P[i * 3], s.P[i * 3 + 1], s.P[i * 3 + 2]);
      let v = ids.get(k); if (v === undefined) { v = next++; ids.set(k, v); } id[i] = v;
    }
    const acc = new Float64Array(next * 3);
    for (let t = 0; t < s.I.length; t += 3) {
      const a = s.I[t], b = s.I[t + 1], c = s.I[t + 2];
      const n = cross(sub(s.pos(b), s.pos(a)), sub(s.pos(c), s.pos(a)));
      for (const v of [a, b, c]) { acc[id[v] * 3] += n[0]; acc[id[v] * 3 + 1] += n[1]; acc[id[v] * 3 + 2] += n[2]; }
    }
    for (let i = 0; i < s.nv; i++) {
      const n = norm([acc[id[i] * 3], acc[id[i] * 3 + 1], acc[id[i] * 3 + 2]]);
      s.N[i * 3] = n[0]; s.N[i * 3 + 1] = n[1]; s.N[i * 3 + 2] = n[2];
    }
  }

  // Surface of revolution around Z. desc: {profile:[[r,z]..], seg, rscale(t), zoff(t,r,z), color(sample), offset, yaw}
  function lathe(s, d) {
    const M = d.profile.length, N = Math.max(3, d.seg || 48);
    const cum = [0];
    for (let i = 1; i < M; i++) cum.push(cum[i - 1] + Math.hypot(d.profile[i][0] - d.profile[i - 1][0], d.profile[i][1] - d.profile[i - 1][1]));
    const total = cum[M - 1] || 1;
    const cy = Math.cos(d.yaw || 0), sy = Math.sin(d.yaw || 0), off = d.offset || [0, 0, 0];
    const base = s.nv;
    for (let i = 0; i < M; i++) {
      const [pr, pz] = d.profile[i];
      for (let j = 0; j <= N; j++) {
        const th = TWO_PI * j / N, te = j === N ? 0 : th;
        const sc = d.rscale ? d.rscale(te) : 1;
        const r = pr * sc;
        const zo = d.zoff ? d.zoff(te, r, pz) : 0;
        const ct = j === N ? 1 : Math.cos(th), st = j === N ? 0 : Math.sin(th);
        const lx = r * ct, ly = r * st, lz = pz + zo;
        const col = d.color ? d.color({ theta: te, pr, r, z: lz, pz, t: cum[i] / total }) : s.base;
        s.vert([lx * cy - ly * sy + off[0], lx * sy + ly * cy + off[1], lz + off[2]], [0, 0, 1], col);
      }
    }
    for (let i = 0; i + 1 < M; i++) for (let j = 0; j < N; j++) {
      const A = base + i * (N + 1) + j, B = A + 1, D = base + (i + 1) * (N + 1) + j, C = D + 1;
      if (d.profile[i][0] > 1e-5) s.tri(A, B, C);
      if (d.profile[i + 1][0] > 1e-5) s.tri(A, C, D);
    }
  }

  function ellipsoid(s, c, ax, ay, az, seg, rings, col) {
    const N = Math.max(3, seg), R = Math.max(2, rings);
    const flip = dot(cross(ax, ay), az) < 0, base = s.nv;
    for (let k = 0; k <= R; k++) {
      const phi = -Math.PI / 2 + Math.PI * k / R;
      const z = k === 0 ? -1 : k === R ? 1 : Math.sin(phi), rad = k === 0 || k === R ? 0 : Math.cos(phi);
      for (let j = 0; j <= N; j++) {
        const th = TWO_PI * j / N, ct = j === N ? 1 : Math.cos(th), st = j === N ? 0 : Math.sin(th);
        s.vert(add(add(add(c, mul(ax, rad * ct)), mul(ay, rad * st)), mul(az, z)), [0, 0, 1], col);
      }
    }
    for (let k = 0; k < R; k++) for (let j = 0; j < N; j++) {
      const A = base + k * (N + 1) + j, B = A + 1, D = base + (k + 1) * (N + 1) + j, C = D + 1;
      if (k !== 0) flip ? s.tri(A, C, B) : s.tri(A, B, C);
      if (k + 1 !== R) flip ? s.tri(A, D, C) : s.tri(A, C, D);
    }
  }

  function torus(s, c, R, r, segMaj, segMin, color) {
    const prof = [];
    for (let i = 0; i <= segMin; i++) {
      const p = TWO_PI * i / segMin;
      prof.push([R + r * (i === segMin ? 1 : Math.cos(p)), r * (i === segMin ? 0 : Math.sin(p))]);
    }
    lathe(s, { profile: prof, seg: segMaj, offset: c, color });
  }

  function appendSection(dst, src) {
    const b = dst.nv;
    dst.P.push(...src.P); dst.N.push(...src.N); dst.C.push(...src.C);
    for (const i of src.I) dst.I.push(i + b);
  }

  // ---- slicing
  function triangulate(poly) {
    const out = []; const V = poly.map((_, i) => i);
    const c2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let guard = poly.length * poly.length + 16;
    while (V.length > 3 && guard-- > 0) {
      let found = false; const n = V.length;
      for (let k = 0; k < n; k++) {
        const ia = V[(k + n - 1) % n], ib = V[k], ic = V[(k + 1) % n];
        const turn = c2(poly[ia], poly[ib], poly[ic]);
        if (Math.abs(turn) < 1e-9) { out.push(ia, ib, ic); V.splice(k, 1); found = true; break; }
        if (turn < 0) continue;
        let blocked = false;
        for (let m = 0; m < n && !blocked; m++) {
          const ip = V[m]; if (ip === ia || ip === ib || ip === ic) continue;
          const p = poly[ip];
          blocked = c2(poly[ia], poly[ib], p) > 1e-7 && c2(poly[ib], poly[ic], p) > 1e-7 && c2(poly[ic], poly[ia], p) > 1e-7;
        }
        if (blocked) continue;
        out.push(ia, ib, ic); V.splice(k, 1); found = true; break;
      }
      if (!found) { for (let k = 1; k + 1 < V.length; k++) out.push(V[0], V[k], V[k + 1]); return out; }
    }
    if (V.length === 3) out.push(V[0], V[1], V[2]);
    return out;
  }

  function lexLess(s, a, b) {
    for (let k = 0; k < 3; k++) { const x = s.P[a * 3 + k], y = s.P[b * 3 + k]; if (x !== y) return x < y; }
    return false;
  }

  // keep = +1 keeps X <= plane, -1 keeps X >= plane. Caps the opening.
  function clipX(src, plane, keep) {
    const side = keep >= 0 ? 1 : -1, nv = src.nv;
    const D = new Float64Array(nv); let anyKept = false, anyRem = false;
    for (let i = 0; i < nv; i++) {
      let d = side * (src.P[i * 3] - plane); if (Math.abs(d) < 1e-4) d = -1e-4;
      D[i] = d; if (d <= 0) anyKept = true; else anyRem = true;
    }
    if (!anyRem) return src;
    const out = src.style();
    if (!anyKept) return out;
    const remap = new Int32Array(nv).fill(-1), edge = new Map(), segs = [];
    const keepV = (i) => {
      if (remap[i] < 0) remap[i] = out.vert(src.pos(i), [src.N[i * 3], src.N[i * 3 + 1], src.N[i * 3 + 2]], [src.C[i * 3], src.C[i * 3 + 1], src.C[i * 3 + 2]]);
      return remap[i];
    };
    const edgeV = (i0, i1) => {
      const key = Math.min(i0, i1) * 1048576 + Math.max(i0, i1);
      const hit = edge.get(key); if (hit !== undefined) return hit;
      let f = i0, t = i1; if (lexLess(src, i1, i0)) { f = i1; t = i0; }
      const tt = D[f] / (D[f] - D[t]);
      const lp = (arr) => [lerp(arr[f * 3], arr[t * 3], tt), lerp(arr[f * 3 + 1], arr[t * 3 + 1], tt), lerp(arr[f * 3 + 2], arr[t * 3 + 2], tt)];
      const p = lp(src.P); p[0] = plane;
      const v = out.vert(p, norm(lp(src.N)), lp(src.C));
      edge.set(key, v); return v;
    };
    for (let t = 0; t < src.I.length; t += 3) {
      const tri = [src.I[t], src.I[t + 1], src.I[t + 2]], k = tri.map((i) => D[i] <= 0);
      const nk = k[0] + k[1] + k[2];
      if (nk === 0) continue;
      if (nk === 3) { out.tri(keepV(tri[0]), keepV(tri[1]), keepV(tri[2])); continue; }
      const poly = []; let exitV = -1, entryV = -1;
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3], ka = k[e], kb = k[(e + 1) % 3];
        if (ka) poly.push(keepV(a));
        if (ka !== kb) { const iv = edgeV(a, b); poly.push(iv); if (ka) exitV = iv; else entryV = iv; }
      }
      for (let q = 1; q + 1 < poly.length; q++) out.tri(poly[0], poly[q], poly[q + 1]);
      if (exitV >= 0 && entryV >= 0) {
        const A = out.pos(entryV), B = out.pos(exitV);
        if ((A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2 > 1e-10) segs.push([A, B]);
      }
    }
    // caps
    const ck = (p) => Math.round(p[1] * 1024) + ',' + Math.round(p[2] * 1024);
    const starts = new Map();
    segs.forEach((sg, i) => { const k = ck(sg[0]); if (!starts.has(k)) starts.set(k, []); starts.get(k).push(i); });
    const used = new Array(segs.length).fill(false);
    for (let f = 0; f < segs.length; f++) {
      if (used[f]) continue;
      const loop = [segs[f][0]]; used[f] = true; let cur = f; const sk = ck(segs[f][0]); let guard = segs.length + 2;
      while (guard-- > 0) {
        const ek = ck(segs[cur][1]); if (ek === sk) break;
        const cand = (starts.get(ek) || []).find((i) => !used[i]);
        if (cand === undefined) break;
        used[cand] = true; loop.push(segs[cand][0]); cur = cand;
      }
      if (loop.length < 3) continue;
      let poly = loop.map((p) => [side * p[1], p[2]]);
      let area = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
      if (Math.abs(area * 0.5) < 1e-4) continue;
      if (area < 0) { poly.reverse(); loop.reverse(); }
      const tris = triangulate(poly), base = out.nv;
      for (const p of loop) out.vert([plane, p[1], p[2]], [side, 0, 0], out.cap);
      for (let q = 0; q + 2 < tris.length; q += 3) out.tri(base + tris[q], base + tris[q + 1], base + tris[q + 2]);
    }
    return out;
  }

  function clipSet(set, minX, maxX) {
    const out = { sections: [], stack: set.stack };
    if (maxX <= minX) return out;
    for (const s of set.sections) {
      const a = clipX(s, maxX, 1); if (a.empty()) continue;
      const b = clipX(a, minX, -1); if (!b.empty()) out.sections.push(b);
    }
    return out;
  }
  function translateSet(set, dx, dy, dz) { for (const s of set.sections) for (let i = 0; i < s.P.length; i += 3) { s.P[i] += dx; s.P[i + 1] += dy; s.P[i + 2] += dz; } }
  function naturalHalfX(set) { let m = 0; for (const s of set.sections) for (let i = 0; i < s.P.length; i += 3) m = Math.max(m, Math.abs(s.P[i])); return m || BASE_HALF; }

  // ---- profiles
  function slabProfile(R, H, bb, bt, cs, top, bottom) {
    const P = [[0, 0]]; bb = clamp(bb, 0.01, Math.min(R, H) / 2); bt = clamp(bt, 0.01, Math.min(R, H) / 2);
    const bi = R - bb;
    for (let k = 1; k <= bottom; k++) P.push([bi * k / (bottom + 1), 0]);
    P.push([bi, 0]);
    for (let s = 1; s <= cs; s++) { const a = -Math.PI / 2 + Math.PI / 2 * s / cs; P.push([bi + bb * Math.cos(a), bb + bb * Math.sin(a)]); }
    const sb = bb, stp = H - bt;
    if (stp > sb + 1e-3) { const n = Math.max(1, Math.floor((stp - sb) / 4)); for (let s = 1; s <= n; s++) P.push([R, sb + (stp - sb) * s / n]); }
    const ti = R - bt;
    for (let s = 1; s <= cs; s++) { const a = Math.PI / 2 * s / cs; P.push([ti + bt * Math.cos(a), stp + bt * Math.sin(a)]); }
    for (let k = top; k >= 1; k--) P.push([ti * k / (top + 1), H]);
    P.push([0, H]);
    return P;
  }
  function domeProfile(R, base, dome, ex, bevel, segs) {
    bevel = clamp(bevel, 0.01, Math.min(R / 2, base));
    const inner = R - bevel, P = [[0, 0], [inner * 0.33, 0], [inner * 0.66, 0], [inner, 0]];
    for (let s = 1; s <= 4; s++) { const a = -Math.PI / 2 + Math.PI / 2 * s / 4; P.push([inner + bevel * Math.cos(a), bevel + bevel * Math.sin(a)]); }
    if (base > bevel + 1e-3) P.push([R, base]);
    const e = 2 / Math.max(1.01, ex);
    for (let k = 1; k < segs; k++) { const a = Math.PI / 2 * k / segs; P.push([R * Math.pow(Math.cos(a), e), base + dome * Math.pow(Math.sin(a), e)]); }
    P.push([0, base + dome]);
    return P;
  }
  const domeZ = (r, R, base, dome, ex) => base + dome * Math.pow(Math.max(0, 1 - Math.pow(clamp01(Math.abs(r) / R), ex)), 1 / ex);
  function domeN(x, y, R, base, dome, ex) {
    const r = Math.hypot(x, y), z = domeZ(r, R, base, dome, ex) - base;
    const dr = ex * Math.pow(Math.max(r, 1e-4), ex - 1) / Math.pow(R, ex), dz = ex * Math.pow(Math.max(z, 1e-4), ex - 1) / Math.pow(dome, ex);
    return norm([dr * (r > 1e-4 ? x / r : 0), dr * (r > 1e-4 ? y / r : 0), dz]);
  }

  // ---------------------------------------------------------------- food
  const K = { BottomBun: 0, Patty: 1, Cheese: 2, Lettuce: 3, Tomato: 4, Onion: 5, Pickles: 6, MiddleBun: 7, TopBun: 8 };
  const NAMES = ['Bottom Bun', 'Patty', 'Cheese', 'Lettuce', 'Tomato', 'Onion Rings', 'Pickles', 'Middle Bun', 'Top Bun'];
  const STACK = [18, 14, 3.6, 4, 6.2, 4.4, 3, 12, 27.5];
  const EYE_EDGE = [46, 45, 47, 50, 41, 34, 37, 46, 38];

  function bottomBun(p) {
    const r = new Rng(p.seed * 7919 + 11), R = 50, H = 18, bt = 3.5, s = new Section(hex(Palette.BurgerBun), hex(0xF4DCA8), 0.62);
    const ph = r.range(0, TWO_PI);
    lathe(s, { profile: slabProfile(R, H, 6, bt, 5, 4, 1), seg: 56, rscale: (t) => 1 + 0.006 * Math.sin(3 * t + ph),
      color: (q) => {
        if (q.pz >= H - 1e-3 && q.pr <= R - bt + 1e-3) return mix(hex(0xF7E2B3), hex(0xEBC98C), smooth(0.55, 1, q.pr / (R - bt)));
        const h = q.pz / H; return mix(mix(hex(0xB97834), hex(Palette.BurgerBun), smooth(0, 0.45, h)), hex(0xE8B46C), smooth(0.55, 0.95, h));
      } });
    smoothNormals(s); return { sections: [s], stack: H };
  }
  function middleBun(p) {
    const r = new Rng(p.seed * 31 + 5), R = 49, H = 12, bv = 4.5, s = new Section(hex(Palette.BurgerBun), hex(0xF4DCA8), 0.62);
    const ph = r.range(0, TWO_PI);
    lathe(s, { profile: slabProfile(R, H, bv, bv, 5, 4, 4), seg: 56, rscale: (t) => 1 + 0.006 * Math.sin(4 * t + ph),
      color: (q) => {
        if ((q.pz >= H - 1e-3 || q.pz <= 1e-3) && q.pr <= R - bv + 1e-3) return mix(hex(0xF7E2B3), hex(0xEBC98C), smooth(0.55, 1, q.pr / (R - bv)));
        return mix(hex(0xC98A42), hex(0xE2A85E), 1 - Math.abs(q.pz / H - 0.5) * 2);
      } });
    smoothNormals(s); return { sections: [s], stack: H };
  }
  function topBun(p) {
    const r = new Rng(p.seed * 977 + 3), R = 51, B = 3.5, Dm = 24, E = 2.4;
    const s = new Section(hex(0xDE9F55), hex(0xF4DCA8), 0.5);
    lathe(s, { profile: domeProfile(R, B, Dm, E, 2.5, 14), seg: 56, color: (q) => {
      if (q.pz <= 1e-3) return hex(0xF3D49A);
      const h = clamp01((q.pz - B) / Dm);
      let c = mix(hex(0xC47F3C), hex(0xDE9F55), smooth(0, 0.45, h)); c = mix(c, hex(0xEDB66E), smooth(0.5, 0.9, h));
      return mix(c, hex(0xF5C887), smooth(0.9, 1, h) * 0.7);
    } });
    smoothNormals(s);
    const seeds = new Section(hex(0xFFF1CC), hex(0xFFF1CC), 0.4), spin = r.range(0, TWO_PI);
    for (let i = 0; i < 24; i++) {
      const rho = Math.sqrt((i + 0.5) / 24) * 0.8, a = i * 2.39996 + spin;
      const x = rho * R * Math.cos(a), y = rho * R * Math.sin(a), z = domeZ(rho * R, R, B, Dm, E), n = domeN(x, y, R, B, Dm, E);
      const ang = r.range(0, TWO_PI), dir = [Math.cos(ang), Math.sin(ang), 0];
      const t = norm(sub(dir, mul(n, dot(dir, n))), [1, 0, 0]), b = cross(n, t);
      ellipsoid(seeds, add([x, y, z], mul(n, 0.2)), mul(t, 2.4), mul(b, 1.3), mul(n, 0.75), 8, 5, seeds.base);
    }
    smoothNormals(seeds);
    return { sections: [s, seeds], stack: B + Dm };
  }
  function patty(p) {
    const r = new Rng(p.seed * 613 + 17), R = 48, H = 14, s = new Section(hex(0x74452A), hex(0x8E5A3A), 0.75);
    const a1 = r.range(0, TWO_PI), a2 = r.range(0, TWO_PI), a3 = r.range(0, TWO_PI);
    lathe(s, { profile: slabProfile(R, H, 5, 5, 5, 3, 1), seg: 60,
      rscale: (t) => 1 + 0.022 * Math.sin(5 * t + a1) + 0.014 * Math.sin(9 * t + a2) + 0.008 * Math.sin(15 * t + a3),
      color: (q) => {
        const h = q.pz / H; let c = mix(hex(0x5C3520), hex(0x7A4A2C), smooth(0, 0.4, h)); c = mix(c, hex(0x6E4027), smooth(0.8, 1, h));
        const m = 0.5 + 0.5 * Math.sin(13 * q.theta + 3 * Math.sin(5 * q.theta + a1) + q.pr * 0.21); return mix(c, hex(0x8C5636), m * 0.35);
      } });
    smoothNormals(s);
    const g = new Section(hex(0x3F2214), hex(0x3F2214), 0.85), dir = 0.61 + r.range(-0.15, 0.15);
    const al = [Math.cos(dir), Math.sin(dir), 0], ac = [-al[1], al[0], 0];
    for (let k = 0; k < 4; k++) {
      const off = k * 13 - 19.5, half = Math.sqrt(Math.max(0, 42 * 42 - off * off)) - 6; if (half < 4) continue;
      ellipsoid(g, add(mul(ac, off), [0, 0, H - 0.15]), mul(al, half), mul(ac, 1.8), [0, 0, 0.9], 16, 5, g.base);
    }
    smoothNormals(g);
    return { sections: [s, g], stack: H };
  }
  function cheese(p) {
    const r = new Rng(p.seed * 337 + 29), H = 3.6, droop = 1.5 + 9 * clamp01(p.melt), s = new Section(hex(Palette.CheeseYellow), hex(0xFFD46B), 0.35);
    const yaw = r.range(-0.2, 0.2), rip = r.range(0, TWO_PI);
    lathe(s, { profile: slabProfile(50, H, 1.6, 1.6, 3, 6, 0), seg: 96, yaw,
      rscale: (t) => 1 / Math.pow(Math.pow(Math.abs(Math.cos(t)), 5) + Math.pow(Math.abs(Math.sin(t)), 5), 0.2),
      zoff: (t, rad) => -droop * Math.pow(smooth(44, 62, rad), 1.3) + 0.35 * Math.sin(7 * t + rip) * smooth(30, 50, rad),
      color: (q) => {
        const top = mix(hex(0xFFD976), hex(Palette.CheeseYellow), smooth(20, 55, q.r)), e = mix(top, hex(0xF7B733), smooth(52, 62, q.r));
        return q.pz >= H - 1e-3 ? e : scale(e, 0.92);
      } });
    smoothNormals(s); return { sections: [s], stack: H };
  }
  function lettuce(p) {
    const r = new Rng(p.seed * 1543 + 7), R = 55, H = 3.4, s = new Section(hex(Palette.LettuceGreen), hex(0x9CD47E), 0.45);
    const a1 = r.range(0, TWO_PI), a2 = r.range(0, TWO_PI), a3 = r.range(0, TWO_PI);
    const amp = 1.7 + 2.4 * clamp01(p.flutter) * Math.sin(p.phase), ph = p.phase * 0.5;
    lathe(s, { profile: slabProfile(R, H, 1.4, 1.4, 3, 6, 1), seg: 96,
      rscale: (t) => 1 + 0.06 * Math.sin(9 * t + a1) + 0.035 * Math.sin(16 * t + a2) + 0.02 * Math.sin(23 * t + a3),
      zoff: (t, rad) => { const u = clamp01(rad / R); return amp * u * u * Math.sin(13 * t + a3 + ph) - 2.2 * u * u * u; },
      color: (q) => {
        const u = clamp01(q.pr / R); let c = mix(hex(0xB4E096), hex(0x8CCB6C), smooth(0, 0.55, u)); c = mix(c, hex(0x5E9F43), smooth(0.6, 1, u));
        const rib = Math.pow(Math.abs(Math.cos(3.5 * q.theta + a2)), 30) * (1 - smooth(0.5, 0.95, u)); c = mix(c, hex(0xD9F2C2), rib * 0.55);
        return q.pz >= H - 1e-3 ? c : scale(c, 0.85);
      } });
    smoothNormals(s); return { sections: [s], stack: 4 };
  }
  function tomato(p) {
    const r = new Rng(p.seed * 2203 + 13), R = 44, H = 6.2, bv = 2.6, s = new Section(hex(Palette.TomatoRed), hex(0xEE6E62), 0.32);
    const a1 = r.range(0, TWO_PI), lobe = r.range(0, TWO_PI);
    lathe(s, { profile: slabProfile(R, H, bv, bv, 4, 10, 2), seg: 72, rscale: (t) => 1 + 0.012 * Math.sin(3 * t + a1),
      color: (q) => {
        const face = (q.pz >= H - 1e-3 || q.pz <= 1e-3) && q.pr <= R - bv + 1e-3;
        if (!face) return mix(hex(0xC8433C), hex(0xEC6A5F), q.pz / H);
        const u = q.pr / (R - bv);
        if (u > 0.88) return hex(0xE5544A);
        if (u < 0.2) return mix(hex(0xF7A493), hex(0xF08A7A), u / 0.2);
        const L = Math.cos(6 * q.theta + lobe), ch = smooth(0.1, 0.55, L) * (1 - smooth(0.62, 0.8, u)) * smooth(0.22, 0.34, u);
        if (ch > 0.6 && Math.sin(18 * q.theta + lobe) * Math.sin(u * 40) > 0.55) return hex(0xFBE3A0);
        return mix(hex(0xEE6B5E), hex(0xF9B48A), ch);
      } });
    smoothNormals(s); return { sections: [s], stack: H };
  }
  function onion(p) {
    const r = new Rng(p.seed * 4099 + 19), T = 2.2, s = new Section(hex(0xE9D3EC), hex(0xFBF4F8), 0.35), spin = r.range(0, TWO_PI);
    const cs = Math.cos(spin), sn = Math.sin(spin);
    for (const [x, y, m] of [[-17, -8, 19], [15, 12, 16], [14, -19, 12], [-9, 21, 11], [2, 2, 7.5]]) {
      const maj = m * r.range(0.92, 1.08);
      torus(s, [x * cs - y * sn, x * sn + y * cs, T], maj, T, 40, 10, (q) => {
        const up = clamp01((q.pz + T) / (2 * T)); return mix(q.pr < maj ? hex(0xF2E2F2) : hex(0xD7AEDD), hex(0xFCF4FA), smooth(0.45, 1, up));
      });
    }
    smoothNormals(s); return { sections: [s], stack: 2 * T };
  }
  function pickles(p) {
    const r = new Rng(p.seed * 6007 + 23), CR = 12, H = 2.6, s = new Section(hex(0x8DB04A), hex(0xA9C85E), 0.38), spin = r.range(0, TWO_PI);
    for (let i = 0; i < 7; i++) {
      let c = [0, 0, 0];
      if (i > 0) { const a = spin + (i - 1) * TWO_PI / 6, d = 27 + r.range(-1.5, 1.5); c = [d * Math.cos(a), d * Math.sin(a), 0]; }
      c[2] = r.range(0, 0.4);
      const yaw = r.range(0, TWO_PI), sp = r.range(0, TWO_PI);
      lathe(s, { profile: slabProfile(CR, H, 1, 1, 3, 4, 0), seg: 36, offset: c, yaw, rscale: (t) => 1 + 0.06 * Math.sin(12 * t),
        color: (q) => {
          if (!(q.pz >= H - 1e-3 || q.pz <= 1e-3)) return hex(0x4E7326);
          const u = q.pr / (CR - 1);
          if (u > 0.82) return hex(0x557A2A);
          if (u > 0.35 && u < 0.62 && Math.cos(5 * q.theta + sp) > 0.55) return hex(0xE4EDA6);
          return mix(hex(0xB9D46E), hex(0x8FB24A), smooth(0, 0.8, u));
        } });
    }
    smoothNormals(s); return { sections: [s], stack: 3 };
  }

  function googlyEyes(set, edge, cz, p) {
    const f = norm([p.face[0], p.face[1], 0], [0, -1, 0]), sd = [-f[1], f[0], 0], up = [0, 0, 1];
    const w = new Section(hex(0xFFFFFF), hex(0xFFFFFF), 0.25), pu = new Section(hex(0x2A1A22), hex(0x2A1A22), 0.12), R = 6.2;
    for (const sg of [-1, 1]) {
      const c = add(add(mul(f, edge), mul(sd, sg * 9.5)), mul(up, cz));
      ellipsoid(w, c, mul(sd, R), mul(up, R * 1.08), mul(f, R * 0.62), 14, 9, w.base);
      ellipsoid(pu, add(add(c, mul(f, R * 0.5)), [0, 0, -0.7]), mul(sd, 2.9), mul(up, 3.1), mul(f, 1.4), 10, 7, pu.base);
    }
    smoothNormals(w); smoothNormals(pu); set.sections.push(w, pu);
  }

  const BUILDERS = [bottomBun, patty, cheese, lettuce, tomato, onion, pickles, middleBun, topBun];
  function buildIngredient(kind, params) {
    const p = Object.assign({ seed: 1, melt: 1, flutter: 0, phase: 0, eyes: false, face: [0, -1] }, params);
    const set = BUILDERS[kind](p);
    if (p.eyes) googlyEyes(set, EYE_EDGE[kind], Math.max(set.stack * 0.55, 4.5), p);
    return set;
  }

  // ---- cafe props
  function macaron(R, shell, fill) {
    const m = new Section(shell, fill, 0.6), sh = R * 0.36, fh = R * 0.2;
    lathe(m, { profile: slabProfile(R, sh, R * 0.12, R * 0.08, 3, 1, 1), seg: 32, rscale: (t) => 1 + 0.02 * Math.sin(14 * t), color: () => shell });
    lathe(m, { profile: slabProfile(R * 0.9, fh + 0.2, fh * 0.45, fh * 0.45, 3, 1, 1), seg: 32, offset: [0, 0, sh - 0.1], color: () => fill });
    lathe(m, { profile: slabProfile(R, sh * 1.15, R * 0.08, R * 0.3, 4, 1, 1), seg: 32, offset: [0, 0, sh + fh], rscale: (t) => 1 + 0.02 * Math.sin(14 * t + 1),
      color: (q) => mix(shell, scale(shell, 1.08), q.t) });
    smoothNormals(m); return m;
  }
  function xform(s, tilt, yaw, off) {
    const ct = Math.cos(tilt), st = Math.sin(tilt), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const rot = (x, y, z) => { const a = [x, y * ct - z * st, y * st + z * ct]; return [a[0] * cy - a[1] * sy, a[0] * sy + a[1] * cy, a[2]]; };
    for (let i = 0; i < s.P.length; i += 3) {
      const p = rot(s.P[i], s.P[i + 1], s.P[i + 2]); s.P[i] = p[0] + off[0]; s.P[i + 1] = p[1] + off[1]; s.P[i + 2] = p[2] + off[2];
      const n = rot(s.N[i], s.N[i + 1], s.N[i + 2]); s.N[i] = n[0]; s.N[i + 1] = n[1]; s.N[i + 2] = n[2];
    }
  }
  // ---- extra primitives ------------------------------------------------
  // Orthonormal frame (u, v, w) with w along dir; right-handed so winding is preserved.
  function frameAlong(dir) {
    const w = norm(dir), helper = Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = norm(cross(helper, w)), v = cross(w, u);
    return [u, v, w];
  }
  // Tapered capsule from a (radius ra) to b (radius rb). color(q) gets the lathe sample (q.pz = distance along the axis).
  function capsule(s, a, b, ra, rb, color, seg = 18, flat = 1, upHint = null) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), prof = [];
    for (let k = 0; k <= 5; k++) { const t = -Math.PI / 2 + (Math.PI / 2) * k / 5; prof.push([ra * Math.cos(t), ra * Math.sin(t)]); }
    for (let k = 1; k <= 4; k++) { const t = k / 5; prof.push([lerp(ra, rb, t), len * t]); }
    for (let k = 0; k <= 5; k++) { const t = (Math.PI / 2) * k / 5; prof.push([rb * Math.cos(t), len + rb * Math.sin(t)]); }
    prof[0][0] = 0; prof[prof.length - 1][0] = 0;
    const tmp = new Section(s.base, s.cap, s.rough);
    lathe(tmp, { profile: prof, seg, color: typeof color === 'function' ? color : () => color });
    let [u, v, w] = frameAlong(sub(b, a));
    if (upHint) { u = norm(cross(upHint, w), u); v = cross(w, u); }
    for (let i = 0; i < tmp.P.length; i += 3) {
      const x = tmp.P[i], y = tmp.P[i + 1] * flat, z = tmp.P[i + 2];
      tmp.P[i] = a[0] + u[0] * x + v[0] * y + w[0] * z;
      tmp.P[i + 1] = a[1] + u[1] * x + v[1] * y + w[1] * z;
      tmp.P[i + 2] = a[2] + u[2] * x + v[2] * y + w[2] * z;
    }
    appendSection(s, tmp);
  }
  // Box from a centre and three half-extent vectors (flat shaded).
  function box(s, c, ax, ay, az, col) {
    const faces = [[ax, ay, az], [mul(ax, -1), ay, mul(az, -1)], [ay, az, ax], [mul(ay, -1), az, mul(ax, -1)], [az, ax, ay], [mul(az, -1), ax, mul(ay, -1)]];
    for (const [n] of faces) {
      // Build each face as a quad whose normal points along n.
      const nn = norm(n), others = [ax, ay, az].filter((e) => Math.abs(dot(norm(e), nn)) < 0.5);
      const e1 = others[0], e2 = others[1], ctr = add(c, n);
      let q = [sub(sub(ctr, e1), e2), sub(add(ctr, e1), e2), add(add(ctr, e1), e2), add(sub(ctr, e1), e2)];
      if (dot(cross(sub(q[1], q[0]), sub(q[2], q[0])), nn) < 0) q = [q[0], q[3], q[2], q[1]];
      const b0 = s.nv; for (const p of q) s.vert(p, nn, col); s.tri(b0, b0 + 1, b0 + 2); s.tri(b0, b0 + 2, b0 + 3);
    }
  }

  // ---- realistic hands holding the plate (customer's view; camera at -Y) --------------------
  // Scale: the plate is 198 units across (a 27 cm dinner plate), so 1 cm ~ 7.3 units.
  // An adult hand is ~8.5 cm wide and ~19 cm long; fingers have three segments, the thumb two.
  // The back of the hand is built from four metacarpal "bones" so tendon ridges appear naturally,
  // and a cheap ambient-occlusion pass darkens creases so the skin reads as real.
  function ring(s, c, axis, R, r, col) {
    const tmp = new Section(s.base, s.cap, s.rough);
    torus(tmp, [0, 0, 0], R, r, 40, 10, () => col);
    const [u, v, w] = frameAlong(axis);
    for (let i = 0; i < tmp.P.length; i += 3) {
      const x = tmp.P[i], y = tmp.P[i + 1], z = tmp.P[i + 2];
      tmp.P[i] = c[0] + u[0] * x + v[0] * y + w[0] * z; tmp.P[i + 1] = c[1] + u[1] * x + v[1] * y + w[1] * z; tmp.P[i + 2] = c[2] + u[2] * x + v[2] * y + w[2] * z;
    }
    appendSection(s, tmp);
  }
  // ---- implicit-surface hand ------------------------------------------------------------
  // Each hand is one continuous skin: bones and pads are signed-distance primitives merged with a
  // smooth union (so thumb webbing, knuckles and the wrist blend like real tissue), then meshed
  // with naive surface nets. Normals come from the field gradient; ambient occlusion from the field.
  // Primitives are precomputed once and evaluated on plain numbers (no allocations) because the
  // field is sampled a few hundred thousand times while meshing.
  function roundCone(a, b, r1, r2) {
    const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2], l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
    const sr = Math.sign(rr), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, cz = (a[2] + b[2]) / 2, R = Math.sqrt(l2) / 2 + Math.max(r1, r2);
    return { cx, cy, cz, R, d(x, y, z) {
      const pax = x - a[0], pay = y - a[1], paz = z - a[2], yy = pax * bax + pay * bay + paz * baz, zz = yy - l2;
      const xvx = pax * l2 - bax * yy, xvy = pay * l2 - bay * yy, xvz = paz * l2 - baz * yy, x2 = xvx * xvx + xvy * xvy + xvz * xvz;
      const y2 = yy * yy * l2, z2 = zz * zz * l2, k = sr * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
      if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
    } };
  }
  function ellipsoidSD(c, ax, ay, az) {
    const la = Math.hypot(...ax), lb = Math.hypot(...ay), lc = Math.hypot(...az);
    const ux = mul(ax, 1 / la), uy = mul(ay, 1 / lb), uz = mul(az, 1 / lc);
    return { cx: c[0], cy: c[1], cz: c[2], R: Math.max(la, lb, lc), d(x, y, z) {
      const dx = x - c[0], dy = y - c[1], dz = z - c[2];
      const q0 = (dx * ux[0] + dy * ux[1] + dz * ux[2]), q1 = (dx * uy[0] + dy * uy[1] + dz * uy[2]), q2 = (dx * uz[0] + dy * uz[1] + dz * uz[2]);
      const k0 = Math.hypot(q0 / la, q1 / lb, q2 / lc), k1 = Math.hypot(q0 / (la * la), q1 / (lb * lb), q2 / (lc * lc));
      return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(la, lb, lc);
    } };
  }
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  // Distance to a primitive, or a cheap lower bound when it is clearly too far to matter.
  const primD = (pr, x, y, z, cutoff) => {
    const dc = Math.sqrt((x - pr.cx) ** 2 + (y - pr.cy) ** 2 + (z - pr.cz) ** 2) - pr.R;
    return dc > cutoff ? dc : pr.d(x, y, z);
  };

  // Naive surface nets over the box [lo, hi] with cell size h. Returns a Section (no colours yet).
  function surfaceNets(f, lo, hi, h, sec) {
    const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
    const V = new Float32Array(nx * ny * nz), id = (i, j, k) => i + nx * (j + ny * k);
    const S = 4, cx = Math.ceil((nx - 1) / S) + 1, cy = Math.ceil((ny - 1) / S) + 1, cz = Math.ceil((nz - 1) / S) + 1, C = new Float32Array(cx * cy * cz);
    for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) C[i + cx * (j + cy * k)] = f(lo[0] + i * S * h, lo[1] + j * S * h, lo[2] + k * S * h);
    const safe = S * h * 0.9;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = C[Math.round(i / S) + cx * (Math.round(j / S) + cy * Math.round(k / S))];
      V[id(i, j, k)] = Math.abs(c) > safe ? c : f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
    }
    const cnx = nx - 1, cny = ny - 1, cnz = nz - 1, cell = new Int32Array(cnx * cny * cnz).fill(-1), cid = (i, j, k) => i + cnx * (j + cny * k);
    const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const base = sec.nv;
    for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
      const c = []; let inside = 0;
      for (let b = 0; b < 8; b++) { const v = V[id(i + (b & 1), j + ((b >> 1) & 1), k + ((b >> 2) & 1))]; c.push(v); if (v < 0) inside++; }
      if (inside === 0 || inside === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of E) {
        if ((c[a] < 0) === (c[b] < 0)) continue;
        const t = c[a] / (c[a] - c[b]);
        sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); sz += ((a >> 2) & 1) + t * (((b >> 2) & 1) - ((a >> 2) & 1)); n++;
      }
      cell[cid(i, j, k)] = sec.vert([lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h], [0, 0, 1], [1, 1, 1]) - base + base;
    }
    const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) { sec.tri(a, c, b); sec.tri(a, d, c); } else { sec.tri(a, b, c); sec.tri(a, c, d); } };
    for (let k = 1; k < cnz; k++) for (let j = 1; j < cny; j++) for (let i = 0; i < cnx; i++) {
      const a = V[id(i, j, k)] < 0, b = V[id(i + 1, j, k)] < 0; if (a === b) continue;
      quad(cell[cid(i, j - 1, k - 1)], cell[cid(i, j, k - 1)], cell[cid(i, j, k)], cell[cid(i, j - 1, k)], b);
    }
    for (let k = 1; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 1; i < cnx; i++) {
      const a = V[id(i, j, k)] < 0, b = V[id(i, j + 1, k)] < 0; if (a === b) continue;
      quad(cell[cid(i - 1, j, k - 1)], cell[cid(i - 1, j, k)], cell[cid(i, j, k)], cell[cid(i, j, k - 1)], b);
    }
    for (let k = 0; k < cnz; k++) for (let j = 1; j < cny; j++) for (let i = 1; i < cnx; i++) {
      const a = V[id(i, j, k)] < 0, b = V[id(i, j, k + 1)] < 0; if (a === b) continue;
      quad(cell[cid(i - 1, j - 1, k)], cell[cid(i, j - 1, k)], cell[cid(i, j, k)], cell[cid(i - 1, j, k)], b);
    }
  }

  function holdingHands() {
    const skinBase = hex(0xF3C9AE), skinShade = hex(0xE3AE93), knuckleC = hex(0xE6A894), tipC = hex(0xF0B4A6), nailC = hex(0xF2C2C8), nailTip = hex(0xFFF6F4);
    const skin = new Section(skinBase, skinBase, 0.5); skin.mat = 'skin';
    const nails = new Section(nailC, nailC, 0.22);
    const knit = new Section(hex(Palette.PrimaryPink), hex(Palette.PrimaryPink), 0.9);
    const up = [0, 0, 1];
    // Height of the plate's top surface at (x, y); the thumb rests on it, never inside it.
    const plateTop = (x, y) => {
      const r = Math.hypot(x, y), pr = [[0, 0], [64, 0], [70, 0.15], [78, 1], [88, 3.6], [95.5, 6.4], [97.6, 6.9], [99.2, 6.5], [200, -40]];
      for (let i = 1; i < pr.length; i++) if (r <= pr[i][0]) return lerp(pr[i - 1][1], pr[i][1], (r - pr[i - 1][0]) / (pr[i][0] - pr[i - 1][0]));
      return 0;
    };
    // Customer's grip (measured from the reference picture; plate radius 99, viewer at -Y):
    //  - the thumb lies straight on top of the plate's front corner, pointing away and a little in;
    //  - the back of the hand sits just outside the rim with the wrist below it;
    //  - index and middle fingers curl under the rim and come back out below it, stacked,
    //    tips pointing outwards with the nails facing the viewer; ring and little fingers hide behind.
    for (const side of [-1, 1]) {
      const W = (x, y, z) => [side * x, y, z]; // x = distance outwards from the plate's centre line
      const out = W(1, 0, 0);

      // Thumb (mapped from the reference): root high on the hand, lying straight on the plate's
      // front corner and pointing away and slightly in; thick, with a broad nail.
      const td = norm(W(-0.3, 0.95, 0));
      const tip0 = W(53, -54, 0), ip0 = sub(tip0, mul(td, 19)), mcp0 = sub(ip0, mul(td, 19));
      const tip = [tip0[0], tip0[1], plateTop(tip0[0], tip0[1]) + 10.6]; // tip lifts slightly
      const ip = [ip0[0], ip0[1], plateTop(ip0[0], ip0[1]) + 11.6];
      const mcp = [mcp0[0], mcp0[1], Math.max(plateTop(mcp0[0], mcp0[1]), 6.9) + 13];
      const cmc = W(77, -98, 19);

      // Hand: it stands in front of the plate's corner with its back to the viewer; the wrist and
      // sleeve come in from the lower outside; the fingers wrap under the rim and curl back out.
      const wrist = W(110, -114, 0);
      const arm = norm(W(0.05, -0.8, -0.6));
      const fingers = [
        // knuckle, middle joint, last joint, tip, radius at knuckle / tip
        [W(64, -97, 10), W(48, -98, -1.5), W(48, -109, -1.5), W(79, -110, -1.5), 8.8, 7.4],
        [W(66, -97, 1), W(49, -92, -11), W(50, -107, -14.5), W(80, -109, -15), 9, 7.6],
        [W(70, -98, -9), W(58, -95, -18), W(60, -104, -21), W(68, -105, -21), 8.8, 7.0],
        [W(75, -99, -16), W(65, -96, -23), W(67, -102, -25), W(73, -103, -25), 8.0, 6.4],
      ];
      const body = [], digits = [], joints = [mcp, ip], tips = [tip], fingerNails = [];
      // Back of the hand: a broad, gently domed slab facing the viewer.
      // The back of the hand runs diagonally from the low wrist up to the knuckles by the rim.
      const ha = norm(W(-45, 17, 18)), hb = norm(sub(up, mul(ha, dot(up, ha)))), hc = norm(cross(ha, hb));
      body.push(ellipsoidSD(W(89, -103, 12), mul(ha, 31), mul(hb, 22), mul(hc, 11.5)));
      // Palm side, linking the knuckles to the back of the hand.
      body.push(ellipsoidSD(W(68, -95, 2), W(12, 0, 0), [0, 8, 0], [0, 0, 15]));
      for (const [k] of fingers) body.push(roundCone(lerpV(wrist, k, 0.25), k, 12, 10));
      // Thenar pad at the base of the thumb, and the wrist into the forearm.
      body.push(ellipsoidSD(lerpV(cmc, mcp, 0.2), mul(norm(sub(mcp, cmc)), 12), mul(norm(W(1, 0.2, 0)), 11), mul(up, 9)));
      body.push(roundCone(wrist, add(wrist, mul(arm, 40)), 19, 22));
      // Thumb: three bones and a softly flattened pad.
      const tside = norm(cross(td, up));
      digits.push([roundCone(cmc, mcp, 12.5, 11), roundCone(mcp, ip, 11, 10.4), roundCone(ip, tip, 10.4, 9),
        ellipsoidSD(add(lerpV(ip, tip, 0.45), [0, 0, -0.6]), mul(td, 10), mul(tside, 10.4), mul(up, 6))]);
      fingers.forEach(([k, p1, p2, t, r0, r1], i) => {
        const rm = lerp(r0, r1, 0.5);
        const segs = [roundCone(k, p1, r0, rm + 0.6), roundCone(p1, p2, rm + 0.6, rm), roundCone(p2, t, rm, r1)];
        segs.blend = i < 2 ? 1.6 : 3; // the curled index and middle fingers stay distinct
        digits.push(segs);
        joints.push(k, p1, p2); tips.push(t);
        if (i < 2) fingerNails.push([p2, t, r1]);
      });
      const field = (x, y, z) => {
        let b = 1e9;
        for (const pr of body) b = smin(b, primD(pr, x, y, z, b + 9), 9);
        for (const segs of digits) {
          let d = 1e9; for (const pr of segs) d = smin(d, primD(pr, x, y, z, Math.min(d, b) + 5), 3);
          b = smin(b, d, segs.blend || 4);
        }
        return b;
      };
      const fieldV = (q) => field(q[0], q[1], q[2]);
      const pts = [wrist, add(wrist, mul(arm, 40)), cmc, mcp, ip, tip, W(89, -103, 12), W(118, -104, 34), W(80, -98, 40), ...joints, ...tips];
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const q of pts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a] - 30); hi[a] = Math.max(hi[a], q[a] + 30); }
      const startV = skin.nv;
      surfaceNets(field, lo, hi, 2.4, skin);
      // Normals from the field gradient; colours: lighter on top, warmer knuckles and fingertips,
      // and field-based ambient occlusion in the creases.
      const e = 0.6;
      for (let v = startV; v < skin.nv; v++) {
        const q = skin.pos(v);
        const n = norm([field(q[0] + e, q[1], q[2]) - field(q[0] - e, q[1], q[2]), field(q[0], q[1] + e, q[2]) - field(q[0], q[1] - e, q[2]), field(q[0], q[1], q[2] + e) - field(q[0], q[1], q[2] - e)]);
        skin.N[v * 3] = n[0]; skin.N[v * 3 + 1] = n[1]; skin.N[v * 3 + 2] = n[2];
        let col = mix(skinShade, skinBase, clamp01(n[2] * 0.7 + 0.55));
        for (const j of joints) { const d = Math.hypot(q[0] - j[0], q[1] - j[1], q[2] - j[2]); col = mix(col, knuckleC, 0.32 * Math.exp(-(d * d) / 90)); }
        for (const t of tips) { const d = Math.hypot(q[0] - t[0], q[1] - t[1], q[2] - t[2]); col = mix(col, tipC, 0.55 * Math.exp(-(d * d) / 110)); }
        const occ = clamp01(fieldV(add(q, mul(n, 7))) / 7);
        col = scale(col, 0.72 + 0.28 * occ);
        skin.C[v * 3] = col[0]; skin.C[v * 3 + 1] = col[1] * 0.99; skin.C[v * 3 + 2] = col[2] * 0.98;
      }
      for (let t = 0; t < skin.I.length; t += 3) {
        const a = skin.I[t], b = skin.I[t + 1], c = skin.I[t + 2];
        if (a < startV) continue;
        const fn = cross(sub(skin.pos(b), skin.pos(a)), sub(skin.pos(c), skin.pos(a)));
        const nAvg = [skin.N[a * 3] + skin.N[b * 3] + skin.N[c * 3], skin.N[a * 3 + 1] + skin.N[b * 3 + 1] + skin.N[c * 3 + 1], skin.N[a * 3 + 2] + skin.N[b * 3 + 2] + skin.N[c * 3 + 2]];
        if (dot(fn, nAvg) < 0) { skin.I[t + 1] = c; skin.I[t + 2] = b; }
      }
      // Nails sit on the skin: march along a direction until the field surface is reached.
      const onSkin = (q, dir) => { let s = 30; while (s > -10 && fieldV(add(q, mul(dir, s))) > 0) s -= 0.25; return add(q, mul(dir, s)); };
      // Thumbnail: broad pink nail with a pale half-moon and white free edge.
      const nd = norm(sub(tip, ip)), nside = norm(cross(nd, up)), ntop = norm(add(cross(nside, nd), [0, -0.55, 0]));
      ellipsoid(nails, add(onSkin(add(tip, mul(nd, -3)), ntop), mul(ntop, 0.6)), mul(nd, 9.8), mul(nside, 7.8), mul(ntop, 1.8), 18, 9, nailC);
      ellipsoid(nails, add(onSkin(add(tip, mul(nd, -11.5)), ntop), mul(ntop, 0.9)), mul(nd, 2.2), mul(nside, 5.2), mul(ntop, 1.4), 10, 6, nailTip);
      ellipsoid(nails, add(onSkin(add(tip, mul(nd, 4.6)), ntop), mul(ntop, 0.5)), mul(nd, 1.8), mul(nside, 6.8), mul(ntop, 1.4), 10, 6, nailTip);
      // Nails on the curled index and middle fingertips, facing the viewer.
      for (const [a0, a1, r] of fingerNails) {
        const dir = norm(sub(a1, a0)), face = norm(sub([0, -1, 0.45], mul(dir, dot([0, -1, 0.45], dir)))), s2 = norm(cross(dir, face));
        const c = onSkin(add(a1, mul(dir, -3.4)), face);
        ellipsoid(nails, add(c, mul(face, 0.5)), mul(dir, 7.4), mul(s2, r * 0.78), mul(face, 1.4), 18, 8, nailC);
        ellipsoid(nails, add(onSkin(add(a1, mul(dir, 1.2)), face), mul(face, 0.7)), mul(dir, 1.1), mul(s2, r * 0.62), mul(face, 1.0), 10, 6, nailTip);
      }
      // Pink knit sleeve.
      capsule(knit, add(wrist, mul(arm, 14)), add(wrist, mul(arm, 330)), 31, 50, (q) => {
        const rib = q.pz < 42 ? 0.86 + 0.14 * (Math.floor(q.pz / 5) % 2) : 1;
        const cable = 0.94 + 0.06 * Math.sin(q.theta * 8 + q.pz * 0.05);
        return scale(hex(Palette.PrimaryPink), rib * cable);
      }, 24);
    }
    smoothNormals(nails); smoothNormals(knit);
    for (let i = 0; i < knit.C.length; i += 3) { const ao = 0.8 + 0.2 * clamp01(knit.N[i + 2] * 0.6 + 0.55); knit.C[i] *= ao; knit.C[i + 1] *= ao; knit.C[i + 2] *= ao; }
    return { sections: [skin, nails, knit], stack: 0 };
  }
  // ---- decorated cafe table ------------------------------------------------------------
  // Styling notes: blush pink balanced with teal, lavender and butter-yellow accents; varied
  // prop heights; a linen napkin with gold cutlery; narrow squeeze bottles; fries standing up in
  // a striped cup; a milkshake with marshmallows; a bud vase for a touch of green; negative
  // space left under the plate. Scale: 1 cm ~ 7.3 units.
  function tableDecor(z) {
    const S = new Section(hex(Palette.PrimaryPink), null, 0.45);
    const at = (x, y, dz = 0) => [x, y, z + dz];
    const C = { teal: hex(0x7CC9C0), tealDark: hex(0x58A9A0), lav: hex(0xCDB4F0), lavDark: hex(0xB399DE), butter: hex(0xFFE8A3), gold: hex(0xD9B25A),
      white: hex(0xFFFFFF), cream: hex(Palette.Cream), pink: hex(Palette.PrimaryPink), deep: hex(Palette.DeepPink), red: hex(0xD8403A), mustard: hex(0xF2B931),
      fry: hex(0xF4C25B), fryTip: hex(0xD99A3C), green: hex(0x6FAE52), leaf: hex(0x5B9A44), coffee: hex(0x8A5634), foam: hex(0xF4E3CC) };
    const piece = (fn) => { const t = new Section(); fn(t); smoothNormals(t); appendSection(S, t); };
    const flat = (fn) => { const t = new Section(); fn(t); appendSection(S, t); };

    // Linen napkin (teal) with gold fork and knife, front left.
    flat((t) => { const c = at(-215, 210, 2.2), r = 0.35, ax = [Math.cos(r) * 62, Math.sin(r) * 62, 0], ay = [-Math.sin(r) * 92, Math.cos(r) * 92, 0];
      box(t, c, ax, ay, [0, 0, 2.2], C.teal); box(t, add(c, [0, 0, 2.3]), mul(ax, 0.98), mul(ay, 0.06), [0, 0, 0.3], C.tealDark);
      const fx = add(c, add(mul(ax, -0.35), [0, 0, 3.2])), kx = add(c, add(mul(ax, 0.35), [0, 0, 3.2]));
      box(t, fx, mul(norm(ax), 3.2), mul(norm(ay), 62), [0, 0, 1.1], C.gold);
      for (const o of [-4.5, -1.5, 1.5, 4.5]) box(t, add(add(fx, mul(norm(ay), 70)), mul(norm(ax), o)), mul(norm(ax), 0.9), mul(norm(ay), 13), [0, 0, 1.1], C.gold);
      box(t, kx, mul(norm(ax), 3.6), mul(norm(ay), 70), [0, 0, 1.1], C.gold); box(t, add(kx, mul(norm(ay), 52)), mul(norm(ax), 5.4), mul(norm(ay), 26), [0, 0, 1], hex(0xE7E2DC)); });

    // Strawberry milkshake: tall glass, whipped cream, marshmallows, cherry, striped straw.
    { const b = at(-205, 390);
      piece((t) => lathe(t, { profile: [[0, 0], [30, 0], [31, 2], [29, 5], [18, 9], [13, 16], [13, 26], [20, 34], [33, 60], [38, 100], [41, 130], [40.5, 133], [20, 133], [0, 133]], seg: 44, offset: b,
        color: (q) => (q.pz < 27 ? mix(C.white, hex(0xF7EEF2), q.pz / 27) : mix(hex(0xF29BC2), hex(0xF8BCD6), q.pz / 133)) }));
      piece((t) => { lathe(t, { profile: domeProfile(39, 2, 18, 2.2, 1, 10), seg: 40, offset: add(b, [0, 0, 132]), color: () => C.white });
        torus(t, add(b, [0, 0, 148]), 22, 8, 32, 10, () => C.white); torus(t, add(b, [0, 0, 160]), 12, 7, 28, 10, () => C.white);
        ellipsoid(t, add(b, [0, 0, 168]), [8, 0, 0], [0, 8, 0], [0, 0, 8], 16, 10, C.white); });
      for (const [dx, dy, dz, col] of [[-24, -8, 150, C.pink], [20, 12, 152, C.white], [6, -22, 146, C.lav], [-12, 18, 158, C.butter]]) piece((t) => box(t, add(b, [dx, dy, dz]), [5, 1.5, 0], [-1.5, 5, 0], [0, 0, 5], col));
      piece((t) => ellipsoid(t, add(b, [3, -2, 182]), [9, 0, 0], [0, 9, 0], [0, 0, 8.5], 18, 12, hex(0xE0485A)));
      piece((t) => capsule(t, add(b, [10, 4, 120]), add(b, [34, 6, 230]), 3.4, 3.4, (q) => (Math.floor(q.pz / 9) % 2 ? C.white : C.deep), 10)); }

    // Fries standing in a striped paper cup, back left.
    { const b = at(-150, 430);
      piece((t) => lathe(t, { profile: [[0, 0], [24, 0], [25, 2], [34, 86], [33, 88], [0, 88]], seg: 40, offset: b,
        color: (q) => (q.pz > 84 ? C.white : Math.floor((q.theta / (Math.PI * 2)) * 16) % 2 ? C.white : C.deep) }));
      const r = new Rng(77);
      for (let i = 0; i < 26; i++) { const a = r.range(0, Math.PI * 2), d = r.range(0, 22), h = r.range(100, 150), tilt = [Math.cos(a) * r.range(0.05, 0.22), Math.sin(a) * r.range(0.05, 0.22), 1];
        piece((t) => capsule(t, add(b, [d * Math.cos(a), d * Math.sin(a), 30]), add(b, add([d * Math.cos(a), d * Math.sin(a), 30], mul(norm(tilt), h - 30))), 3.6, 3.4,
          (q) => mix(C.fry, C.fryTip, smooth(h - 60, h - 30, q.pz)), 6)); } }

    // Teal cup and saucer with a latte heart, front right.
    { const b = at(205, 330);
      piece((t) => lathe(t, { profile: [[0, 0], [40, 0], [52, 4], [53, 6], [50, 7], [32, 5], [0, 5]], seg: 48, offset: b, color: (q) => (q.pr > 46 ? C.tealDark : C.teal) }));
      piece((t) => lathe(t, { profile: [[0, 5], [20, 5], [24, 8], [33, 34], [35, 56], [34, 58], [31.5, 55], [0, 55]], seg: 44, offset: b,
        color: (q) => (q.pz >= 54.9 && q.pr < 31.6 ? latte(q) : q.pr > 33 && q.pz > 53 ? C.white : C.teal) }));
      piece((t) => torus(t, add(b, [-36, 0, 32]), 11, 3.4, 24, 8, () => C.teal));
      function latte(q) { const x = q.r * Math.cos(q.theta) / 30, y = q.r * Math.sin(q.theta) / 30 + 0.1;
        const heart = Math.pow(x * x + y * y - 0.35, 3) - x * x * Math.pow(y, 3) * 1.4;
        return heart < 0 ? C.foam : mix(C.coffee, hex(0xA9714A), 0.3); } }

    // Squeeze bottles: ketchup and mustard with narrow nozzles, back right.
    for (const [x, y, col] of [[120, 600, C.red], [165, 580, C.mustard]]) {
      const b = at(x, y);
      piece((t) => lathe(t, { profile: [[0, 0], [20, 0], [22, 3], [22, 112], [19, 122], [12, 128], [0, 128]], seg: 32, offset: b, color: () => col }));
      piece((t) => lathe(t, { profile: [[0, 0], [12.5, 0], [12.5, 10], [6, 14], [3, 34], [1.2, 40], [0, 40]], seg: 20, offset: add(b, [0, 0, 126]), color: () => C.white }));
    }

    // Salt and pepper shakers (pale yellow and lavender).
    for (const [x, y, col] of [[140, 470, C.butter], [170, 488, C.lav]]) piece((t) => lathe(t, { profile: [[0, 0], [12, 0], [13, 3], [12, 34], [10, 42], [0, 44]], seg: 24, offset: at(x, y), color: (q) => (q.pz > 36 ? hex(0xD0D0D8) : col) }));

    // Bud vase with pink tulips and leaves: the tallest prop, back centre-right.
    { const b = at(250, 470);
      piece((t) => lathe(t, { profile: [[0, 0], [22, 0], [30, 20], [32, 48], [20, 84], [12, 104], [14, 110], [0, 110]], seg: 40, offset: b, color: () => C.teal }));
      for (const [dx, dy, h, lean] of [[0, 0, 250, 0], [-22, 6, 215, -0.25], [20, -4, 230, 0.22]]) {
        const top = add(b, [dx + Math.sin(lean) * h * 0.6, dy, h]);
        piece((t) => capsule(t, add(b, [dx * 0.2, dy * 0.2, 100]), top, 2.6, 2.4, () => C.green, 8));
        piece((t) => { for (let k = 0; k < 5; k++) { const a = k * Math.PI * 2 / 5; ellipsoid(t, add(top, [Math.cos(a) * 7, Math.sin(a) * 7, 14]), [Math.cos(a) * 9, Math.sin(a) * 9, 0], [-Math.sin(a) * 8, Math.cos(a) * 8, 0], [0, 0, 18], 12, 8, mix(C.pink, C.deep, k / 5)); } });
      }
      for (const s2 of [-1, 1]) piece((t) => ellipsoid(t, add(b, [s2 * 26, 0, 140]), [s2 * 22, 0, 30], [0, 6, 0], [-s2 * 3, 0, 2], 12, 8, C.leaf)); }

    // Side plate with spare ingredients (story props), back left.
    { const b = at(-110, 600);
      piece((t) => lathe(t, { profile: [[0, 0], [52, 0], [64, 6], [66, 8], [62, 8.5], [50, 3], [0, 3]], seg: 48, offset: b,
        color: (q) => (q.pr > 58 ? C.teal : (Math.floor(q.theta * 6) + Math.floor(q.pr / 10)) % 2 ? C.white : hex(0xE6F4F2)) }));
      const tom = tomato({ seed: 9 }); const pk = pickles({ seed: 4 });
      for (const sec of tom.sections) { const c = new Section(); appendSection(c, sec); for (let i = 0; i < c.P.length; i += 3) { c.P[i] = c.P[i] * 0.5 + b[0] - 10; c.P[i + 1] = c.P[i + 1] * 0.5 + b[1]; c.P[i + 2] = c.P[i + 2] * 0.5 + b[2] + 3.2; } appendSection(S, c); }
      for (const sec of pk.sections) { const c = new Section(); appendSection(c, sec); for (let i = 0; i < c.P.length; i += 3) { c.P[i] = c.P[i] * 0.45 + b[0] + 18; c.P[i + 1] = c.P[i + 1] * 0.45 + b[1] - 12; c.P[i + 2] = c.P[i + 2] * 0.45 + b[2] + 6.4; } appendSection(S, c); } }

    // Pastel macaron tower, back left of centre.
    { const b = at(-245, 520); let zz = 0;
      [0xA8E6CF, 0xF5A6C8, 0xFFE08A, 0xCDB4F0].forEach((c, i) => { const R = 30 - i * 2, m = macaron(R, hex(c), hex(Palette.Cream)); xform(m, 0, i * 0.7, add(b, [0, 0, zz])); appendSection(S, m); zz += R * 0.36 * 2.15 + R * 0.2; }); }

    // Gold tealight holder with a small candle.
    { const b = at(30, 470);
      piece((t) => lathe(t, { profile: [[0, 0], [20, 0], [21, 2], [21, 22], [18, 22], [17, 4], [0, 4]], seg: 32, offset: b, color: () => C.gold }));
      piece((t) => lathe(t, { profile: [[0, 4], [16, 4], [16, 16], [0, 16]], seg: 24, offset: b, color: () => C.cream }));
      piece((t) => ellipsoid(t, add(b, [0, 0, 26]), [3.5, 0, 0], [0, 3.5, 0], [0, 0, 8], 12, 8, hex(0xFFD36B))); }

    return { sections: [S], stack: 0 };
  }

  function plate() {
    const s = new Section(hex(0xFFF7FA), hex(0xFFFFFF), 0.22);
    const prof = [[0, -2.4], [35, -2.4], [68, -2.4], [72, -1.9], [80, -0.6], [90, 1.6], [97, 4.4], [99.2, 5.6], [99, 6.5], [97.6, 6.9], [95.5, 6.4], [88, 3.6], [78, 1], [70, 0.15], [64, 0], [45, 0], [25, 0], [0, 0]];
    let tot = 0, top = 0;
    for (let i = 1; i < prof.length; i++) { tot += Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]); if (i === 8) top = tot; }
    const tt = top / tot;
    lathe(s, { profile: prof, seg: 72, color: (q) => {
      if (q.pr > 93) return hex(Palette.PrimaryPink);
      if (q.t <= tt) return hex(0xFCE3EE);
      return mix(mix(hex(0xFFFBF7), hex(0xFFFFFF), smooth(0, 60, q.pr)), hex(Palette.LightPink), smooth(80, 92, q.pr));
    } });
    smoothNormals(s); return { sections: [s], stack: 0 };
  }
  function tablecloth(half, cell, z) {
    const s = new Section(hex(Palette.LightPink), null, 0.85), n = Math.ceil(2 * half / cell);
    const W = hex(0xFFFFFF), L = hex(0xFFDDEA), P = hex(0xF8B4D0);
    for (let ix = 0; ix < n; ix++) for (let iy = 0; iy < n; iy++) {
      const x0 = -half + ix * cell, y0 = -half + iy * cell, a = ix % 2 === 0, b = iy % 2 === 0, c = a && b ? P : a || b ? L : W;
      const base = s.nv;
      for (const [x, y] of [[x0, y0], [x0 + cell, y0], [x0 + cell, y0 + cell], [x0, y0 + cell]]) s.vert([x, y, z], [0, 0, 1], c);
      s.tri(base, base + 1, base + 2); s.tri(base, base + 2, base + 3);
    }
    return { sections: [s], stack: 0 };
  }
  const SWEETS = [0xF5A6C8, 0xA8E6CF, 0xFFE08A, 0xCDB4F0, 0xFFC3A0, 0xFFD6E7];
  function decorChunk(idx, H) {
    const r = new Rng((idx * 2654435761 + 12345) >>> 0), all = new Section(hex(Palette.PrimaryPink), null, 0.55);
    const z0 = Math.max(140, idx * H), z1 = (idx + 1) * H;
    for (let i = 0; i < 2; i++) {
      const sg = (idx + i) % 2 === 0 ? -1 : 1, R = r.range(26, 40), sh = hex(SWEETS[r.int(0, 5)]);
      const m = macaron(R, sh, hex(Palette.Cream));
      xform(m, r.range(0.6, 1.2), r.range(0, TWO_PI), [sg * r.range(300, 480), r.range(380, 820), r.range(z0, Math.max(z0 + 1, z1))]);
      appendSection(all, m);
    }
    for (let i = 0; i < 3; i++) {
      const sz = r.range(9, 20), c = hex(SWEETS[r.int(0, 5)]), sg = r.f() < 0.5 ? -1 : 1, b = new Section(c);
      ellipsoid(b, [sg * r.range(280, 480), r.range(300, 900), r.range(z0, Math.max(z0 + 1, z1))], [sz, 0, 0], [0, sz, 0], [0, 0, sz], 16, 10, c);
      smoothNormals(b); appendSection(all, b);
    }
    return { sections: [all], stack: 0 };
  }
  function tableProps(z) {
    const all = new Section(hex(Palette.PrimaryPink), null, 0.4), base = [-215, 230, z];
    const g = new Section();
    lathe(g, { profile: [[0, 0], [20, 0], [21, 1.5], [20, 3.5], [13, 6], [9, 10], [9, 14], [14, 19], [22, 32], [26, 52], [28.5, 72], [28, 74], [14, 74], [0, 74]], seg: 40, offset: base,
      color: (q) => (q.pz < 15 ? hex(0xFFFFFF) : mix(hex(0xF29BC2), hex(0xF7B6D2), q.pz / 74)) });
    smoothNormals(g); appendSection(all, g);
    const cr = new Section(), wh = hex(0xFFFDF8);
    lathe(cr, { profile: domeProfile(27, 2, 14, 2.2, 1, 10), seg: 40, offset: add(base, [0, 0, 73]), color: () => wh });
    torus(cr, add(base, [0, 0, 84]), 15, 6, 32, 10, () => wh);
    torus(cr, add(base, [0, 0, 93]), 8, 5, 28, 10, () => wh);
    ellipsoid(cr, add(base, [0, 0, 99]), [6, 0, 0], [0, 6, 0], [0, 0, 6], 16, 10, wh);
    smoothNormals(cr); appendSection(all, cr);
    const ch = new Section();
    ellipsoid(ch, add(base, [0, 0, 109]), [6.5, 0, 0], [0, 6.5, 0], [0, 0, 6], 16, 10, hex(0xE0485A));
    smoothNormals(ch); appendSection(all, ch);
    const st = new Section(), d = norm([0.38, 0, 1]), sd = [0, 1, 0];
    ellipsoid(st, add(base, [9, 0, 92]), mul(sd, 2.6), mul(cross(d, sd), 2.6), mul(d, 48), 12, 12, hex(Palette.DeepPink));
    smoothNormals(st); appendSection(all, st);
    let zz = 0;
    [0xA8E6CF, 0xF5A6C8, 0xFFE08A].forEach((c, i) => {
      const R = 24 - i * 1.5, m = macaron(R, hex(c), hex(Palette.Cream));
      xform(m, 0, i * 0.7, [212, 200, z + zz]); appendSection(all, m); zz += R * 0.36 * 2.15 + R * 0.2;
    });
    return { sections: [all], stack: 0 };
  }
  function pulseRing(R, T, color) {
    const s = new Section(color, color, 0.3); torus(s, [0, 0, 0], R, T, 64, 8, () => color); smoothNormals(s);
    return { sections: [s], stack: 0 };
  }

  // ---------------------------------------------------------------- rules
  const Rules = {
    speedStart: 95, speedPerLayer: 3.2, speedMax: 255, travel: 105, tolStart: 6, tolMin: 3.5, minWidth: 3,
    regrowCombo: 3, regrowAmount: 3, doubleDeckerEvery: 15, doubleDeckerBonus: 5, twoStar: 15, threeStar: 40,
  };
  function resolveDrop(top, x, tol, minW) {
    const half = (top.max - top.min) / 2, center = (top.min + top.max) / 2, off = x - center;
    const res = { outcome: 'miss', kept: null, debris: null, side: off >= 0 ? 1 : -1, offset: off, final: x, accuracy: half > 0 ? clamp01(1 - Math.abs(off) / (2 * half)) : 0 };
    if (Math.abs(off) <= tol) { res.outcome = 'perfect'; res.kept = { min: top.min, max: top.max }; res.final = center; res.accuracy = 1; return res; }
    const pmin = x - half, pmax = x + half, omin = Math.max(top.min, pmin), omax = Math.min(top.max, pmax);
    if (omax - omin < minW) { res.debris = { min: pmin, max: pmax }; return res; }
    res.outcome = 'trimmed'; res.kept = { min: omin, max: omax };
    res.debris = off > 0 ? { min: omax, max: pmax } : { min: pmin, max: omin };
    return res;
  }
  function regrow(top, combo, cfg) {
    if (combo < cfg.regrowCombo) return top;
    const c = (top.min + top.max) / 2, h = Math.min(BASE_HALF, (top.max - top.min) / 2 + cfg.regrowAmount / 2);
    return { min: c - h, max: c + h };
  }
  function speedFor(layer, cfg) { const L = Math.max(0, layer - 1), ramp = L < 30 ? L : 30 + (L - 30) * 0.5; return Math.min(cfg.speedMax, cfg.speedStart + cfg.speedPerLayer * ramp); }
  function tolFor(layer, cfg) { return lerp(cfg.tolStart, cfg.tolMin, clamp01(layer / 40)); }
  function stars(score, cfg) { return score >= cfg.threeStar ? 3 : score >= cfg.twoStar ? 2 : 1; }

  class ScoreKeeper {
    reset() { this.score = 0; this.combo = 0; this.bestCombo = 0; this.perfects = 0; this.layers = 0; }
    add(outcome, dd, cfg) {
      const ev = { points: 0, combo: 0, dd: false, milestone: false };
      if (outcome === 'miss') { this.combo = 0; return ev; }
      this.layers++; let pts = 1;
      if (outcome === 'perfect') {
        this.combo++; this.perfects++; this.bestCombo = Math.max(this.bestCombo, this.combo);
        pts += Math.min(this.combo, 4); ev.milestone = this.combo >= 3;
      } else this.combo = 0;
      if (dd) { pts += cfg.doubleDeckerBonus; ev.dd = true; }
      this.score += pts; ev.points = pts; ev.combo = this.combo; return ev;
    }
  }
  class Sequencer {
    reset(seed) { this.r = new Rng(seed); this.last = K.BottomBun; this.prev = K.BottomBun; this.nextSurprise = 6 + this.r.int(0, 4); }
    next(layer, cfg) {
      if (cfg.doubleDeckerEvery > 0 && layer > 0 && layer % cfg.doubleDeckerEvery === 0) { this.prev = this.last; this.last = K.MiddleBun; return K.MiddleBun; }
      if (this.last === K.BottomBun || this.last === K.MiddleBun) { this.prev = this.last; this.last = K.Patty; return K.Patty; }
      const table = [[K.Patty, 5], [K.Cheese, 4], [K.Lettuce, 4], [K.Tomato, 4], [K.Onion, 3], [K.Pickles, 3]].filter(([k]) => k !== this.last && k !== this.prev);
      let pick = this.r.int(0, table.reduce((a, [, w]) => a + w, 0) - 1), chosen = K.Patty;
      for (const [k, w] of table) { if (pick < w) { chosen = k; break; } pick -= w; }
      this.prev = this.last; this.last = chosen; return chosen;
    }
    surprise(layer) { if (layer < this.nextSurprise) return false; this.nextSurprise = layer + 9 + this.r.int(0, 5); return true; }
  }

  global.BurgerCore = {
    K, NAMES, STACK, BASE_HALF, Palette, hex, Rng, Rules,
    buildIngredient, clipSet, translateSet, naturalHalfX, plate, holdingHands, tableDecor, tablecloth, decorChunk, tableProps, pulseRing,
    resolveDrop, regrow, speedFor, tolFor, stars, ScoreKeeper, Sequencer,
    _test: { Section, lathe, clipX, smoothNormals },
  };
})(typeof window !== 'undefined' ? window : globalThis);
