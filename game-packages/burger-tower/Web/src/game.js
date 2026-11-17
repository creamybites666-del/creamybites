// Burger Tower (web) - crane-swing burger stacking.
// A crane swings each ingredient like a pendulum; tap to let go. The ingredient flies off the
// swing, lands on the burger (PERFECT / YUMMY / WOBBLY) and the tower leans and sways with
// every off-centre drop. Three hearts: a miss costs one. Lean too far and the tower topples.
(function () {
  'use strict';
  const B = window.BurgerCore, K = B.K;
  const $ = (id) => document.getElementById(id);
  const stage = $('stage'), canvas = $('view');
  const DEMO = location.hash === '#demo';
  const CAPTURE = !!window.__burgerCapture;

  // Tuning ---------------------------------------------------------------
  const T = {
    rope: 210, hang: 150, gravity: 1500,
    // Medium: a moderate swing that speeds up steadily as the tower grows.
    swingAmp: 0.4, periodStart: 2.7, periodMin: 1.7, periodPerLayer: 0.035,
    // Releases that would land within catchRadius of the burger are guided onto it; grades use the raw aim.
    catchRadius: 62, perfect: 8, yummy: 24, maxOffset: 28, toppleCom: 50,
    hearts: 3, heartEvery: 15, doubleDeckerEvery: 15, doubleDeckerBonus: 5, twoStar: 25, threeStar: 60,
    tableZ: -122.4, maxResting: 8,
  };
  // swing: crane arc (radians), period: swing-time multiplier (>1 = slower), catch: how far off a
  // release may land and still be guided onto the burger, guide: layers with the landing marker.
  const LEVELS = {
    easy: { label: 'EASY', hint: 'Slow swing  •  big catch zone  •  landing guide', swing: 0.28, period: 1.22, catch: 82, guide: Infinity },
    medium: { label: 'MEDIUM', hint: 'Faster swing  •  guide for the first 3 drops', swing: 0.4, period: 1, catch: 68, guide: 3 },
    // Hard used to be 0.52 / 0.82 / 56: eased so it stays a challenge without feeling unfair.
    hard: { label: 'HARD', hint: 'Wide, quick swing  •  for burger pros', swing: 0.46, period: 0.9, catch: 63, guide: 3 },
  };
  const LEVEL_IDS = Object.keys(LEVELS);
  const HANG_TILT = 0.5;
  // Demo run: a burp at 8, hiccups after 12.
  const DEMO_SURPRISES = { 8: 3, 12: 2 };

  // ------------------------------------------------------------- persistence
  const SAVE_KEY = 'burgerTower.v2';
  const save = { best: 0, music: true, sfx: true, level: 'easy', bests: null };
  try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* storage unavailable */ }
  // Best scores are kept per difficulty so an Easy record never hides Hard progress.
  // Older saves had a single best; it carries over to Easy.
  if (!save.bests || typeof save.bests !== 'object') save.bests = { easy: save.best || 0 };
  for (const id of LEVEL_IDS) save.bests[id] = Math.max(0, save.bests[id] | 0);
  if (!LEVELS[save.level]) save.level = 'easy';
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } };

  // ------------------------------------------------------------- game clock & timers
  let gameTime = 0, paused = false;
  const timers = [];
  const after = (sec, fn) => timers.push({ at: gameTime + sec, fn });
  const clearTimers = () => { timers.length = 0; };

  // ------------------------------------------------------------- audio
  const SOUND_FILES = ['Stack', 'Drop', 'Perfect', 'Fall', 'Success', 'Fanfare', 'GameOver', 'Button', 'Star', 'Boing', 'Burp', 'Hiccup'];
  const Sound = {
    ctx: null, buf: {}, musicSrc: null, musicGain: null, ducked: false, last: {},
    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        for (const n of SOUND_FILES.map((s) => 'S_' + s).concat(['M_CafeLoop'])) {
          fetch('audio/' + n + '.wav').then((r) => r.arrayBuffer()).then((a) => this.ctx.decodeAudioData(a))
            .then((d) => { this.buf[n] = d; if (n === 'M_CafeLoop') this.updateMusic(); }).catch(() => {});
        }
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    },
    play(name, pitch = 1, vol = 1) {
      if (window.__burgerAudioLog && save.sfx) window.__burgerAudioLog.push({ t: gameTime, name: 'S_' + name, pitch, vol });
      const b = this.buf['S_' + name];
      if (!save.sfx || !this.ctx || !b) return;
      const now = performance.now();
      if (now - (this.last[name] || 0) < 35) return;
      this.last[name] = now;
      const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
      src.buffer = b; src.playbackRate.value = pitch; g.gain.value = 0.9 * vol;
      src.connect(g).connect(this.ctx.destination); src.start();
    },
    duck(on) {
      if (window.__burgerAudioLog) window.__burgerAudioLog.push({ t: gameTime, duck: on });
      this.ducked = on; this.updateMusic();
    },
    updateMusic() {
      if (!this.ctx) return;
      const want = save.music && this.buf.M_CafeLoop;
      if (want && !this.musicSrc) {
        this.musicSrc = this.ctx.createBufferSource(); this.musicSrc.buffer = this.buf.M_CafeLoop; this.musicSrc.loop = true;
        this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0;
        this.musicSrc.connect(this.musicGain).connect(this.ctx.destination); this.musicSrc.start();
      } else if (!want && this.musicSrc) {
        const s = this.musicSrc; this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08); setTimeout(() => s.stop(), 400);
        this.musicSrc = null; return;
      }
      if (this.musicGain) this.musicGain.gain.setTargetAtTime(this.ducked ? 0.18 : 0.42, this.ctx.currentTime, 0.25);
    },
  };

  // ------------------------------------------------------------- renderer & scene
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 9 / 16, 20, 9000);
  camera.up.set(0, 0, 1);

  const Backdrop = {
    withSign: null, plain: null, sign: false, fitTo: null,
    use(sign) { this.sign = sign; scene.background = sign ? this.withSign : this.plain; },
  };
  // Premium cafe wall: blush-to-cream striped wallpaper with gold pinstripes, a soft glow and the
  // Creamy Bites sign hanging on fine gold chains. Screen-aligned, like a backdrop behind the set.
  // scene.background is stretched to fill the canvas, so the backdrop is painted at the canvas's
  // own shape (1080 px wide, as tall as the stage needs). Tall phones get a taller wall, and the
  // sign stays a true circle instead of being squashed into an ellipse.
  (function backdrop() {
    const W = 1080; let H = 1920;
    const c = document.createElement('canvas'), c2 = document.createElement('canvas');
    const g = c.getContext('2d');
    let tex = null, plain = null, logo = null;
    const SIGN = { x: W / 2, y: 560, r: 185 };
    function wall() {
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#FDEFF2'); grad.addColorStop(0.45, '#F9DCE5'); grad.addColorStop(1, '#F3C3D3');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      // Wide cream stripes with fine gold pinstripes between them.
      for (let x = 0; x < W; x += 120) {
        g.fillStyle = 'rgba(255, 250, 244, 0.32)'; g.fillRect(x, 0, 60, H);
        g.fillStyle = 'rgba(201, 160, 88, 0.22)'; g.fillRect(x + 59, 0, 2, H);
      }
      // Warm glow behind the sign.
      const glow = g.createRadialGradient(SIGN.x, SIGN.y, SIGN.r * 0.6, SIGN.x, SIGN.y, SIGN.r * 2.1);
      glow.addColorStop(0, 'rgba(255, 246, 232, 0.85)'); glow.addColorStop(1, 'rgba(255, 246, 232, 0)');
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
    }
    function goldGrad(x0, y0, x1, y1) {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, '#F6E2A8'); gr.addColorStop(0.35, '#D4A84E'); gr.addColorStop(0.55, '#FBEBB8'); gr.addColorStop(0.8, '#B8862F'); gr.addColorStop(1, '#E9C77A');
      return gr;
    }
    function sign(img) {
      const { x, y, r } = SIGN;
      // Fine chains up to the top of the wall.
      g.strokeStyle = goldGrad(0, 0, W, 0); g.lineWidth = 4;
      for (const dx of [-0.62, 0.62]) {
        g.setLineDash([10, 6]); g.beginPath(); g.moveTo(x + dx * r, y - Math.sqrt(1 - dx * dx) * r); g.lineTo(x + dx * r * 0.55, -10); g.stroke();
      }
      g.setLineDash([]);
      // Soft shadow on the wall.
      g.save(); g.shadowColor = 'rgba(120, 60, 72, 0.32)'; g.shadowBlur = 50; g.shadowOffsetY = 26;
      g.beginPath(); g.arc(x, y, r + 26, 0, Math.PI * 2); g.fillStyle = '#F2E2C4'; g.fill(); g.restore();
      // Polished gold frame: outer bevel, thin dark line, inner bevel.
      g.beginPath(); g.arc(x, y, r + 26, 0, Math.PI * 2); g.fillStyle = goldGrad(x - r, y - r, x + r, y + r); g.fill();
      g.beginPath(); g.arc(x, y, r + 12, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = 'rgba(122, 82, 26, 0.55)'; g.stroke();
      g.beginPath(); g.arc(x, y, r + 7, 0, Math.PI * 2); g.fillStyle = goldGrad(x + r, y - r, x - r, y + r); g.fill();
      // Cream face with the logo.
      g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
      g.fillStyle = '#FFFDF8'; g.fillRect(x - r, y - r, 2 * r, 2 * r);
      if (img) { const sz = r * 2 * 1.02; g.drawImage(img, x - sz / 2, y - sz / 2, sz, sz); }
      // Gentle inner shading so the face looks recessed in the frame.
      const inner = g.createRadialGradient(x, y - r * 0.2, r * 0.7, x, y, r);
      inner.addColorStop(0, 'rgba(0,0,0,0)'); inner.addColorStop(1, 'rgba(110, 72, 30, 0.16)');
      g.fillStyle = inner; g.fillRect(x - r, y - r, 2 * r, 2 * r);
      g.restore();
      // Specular sweep across the frame.
      g.beginPath(); g.arc(x, y, r + 19, Math.PI * 1.08, Math.PI * 1.42); g.lineWidth = 6; g.strokeStyle = 'rgba(255, 252, 235, 0.75)'; g.stroke();
    }
    // Two versions: plain wall for the welcome screen (the logo is a big UI medallion there) and
    // wall + hanging sign while playing.
    function paint() {
      // Fresh textures each time: a GPU texture cannot change size after its first upload.
      if (tex) tex.dispose();
      if (plain) plain.dispose();
      c.width = c2.width = W; c.height = c2.height = H;
      wall(); c2.getContext('2d').drawImage(c, 0, 0);
      sign(logo);
      tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      plain = new THREE.CanvasTexture(c2); plain.colorSpace = THREE.SRGBColorSpace;
      Backdrop.withSign = tex; Backdrop.plain = plain; Backdrop.use(Backdrop.sign);
    }
    Backdrop.fitTo = (w, h) => {
      // The stage is 9:16 or taller; never paint shorter than 1920.
      const want = Math.max(1920, Math.min(4096, Math.round(W * h / Math.max(1, w))));
      if (Math.abs(want - H) < 6 && tex) return;
      H = want; paint();
    };
    paint();
    const img = new Image();
    img.crossOrigin = 'anonymous'; // Creamy Bites: keeps the canvas untainted when hosted in a sandboxed frame.
    img.onload = () => { logo = img; paint(); };
    img.src = 'img/CreamyBites.jpg';
  })();

  scene.add(new THREE.HemisphereLight(0xfff6f9, 0xf3a6c6, 1.25));
  const key = new THREE.DirectionalLight(0xfff4e8, 2.1);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0008; key.shadow.normalBias = 0.6;
  Object.assign(key.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 10, far: 2600 });
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xffd6e7, 0.55); fill.position.set(400, -300, 150); scene.add(fill);
  const keyDir = new THREE.Vector3(0.35, 0.55, -0.76).normalize();

  const matCache = new Map();
  const foodMat = (rough) => {
    const k = Math.round(rough * 100);
    if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0 }));
    return matCache.get(k);
  };
  function toGroup(set, opts = {}) {
    const grp = new THREE.Group();
    for (const s of set.sections) {
      if (!s.I.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(s.P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(s.N, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(s.C, 3));
      g.setIndex(s.I);
      const m = new THREE.Mesh(g, opts.material || (s.mat === 'skin' ? skinMat : s.mat === 'gold' ? goldMat : foodMat(s.rough)));
      m.castShadow = opts.cast !== false; m.receiveShadow = opts.receive !== false;
      grp.add(m);
    }
    return grp;
  }
  // Soft, slightly velvety skin (sheen fakes the light scattering of real skin).
  const skinMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.52, metalness: 0, sheen: 0.45, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffd2c2), clearcoat: 0.04, clearcoatRoughness: 0.6 });
  const goldMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.28 });
  const disposeGroup = (grp) => grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); });

  // The customer holds the plate up in both hands; the cafe table sits far below.
  const holder = new THREE.Group(); scene.add(holder);
  // The plate marks the stencil buffer so the palm skin under its rim can be hidden behind it.
  const plateGroup = toGroup(B.plate());
  for (const m of plateGroup.children) {
    m.material = m.material.clone();
    Object.assign(m.material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  }
  holder.add(plateGroup);
  // Hands: the picture of the customer's hands (img/Hands.webp, cut from the art reference) is laid
  // on a quad locked to the plate, drawn over the scene exactly as painted. The 3D hands stay
  // invisible and only cast their soft shadows on the table.
  // Only the parts below the plate cast shadows (onto the table): no thumb or finger shadows on
  // the plate itself.
  renderer.localClippingEnabled = true;
  const shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false,
    clippingPlanes: [new THREE.Plane(new THREE.Vector3(0, 0, -1), -4)], clipShadows: true });
  const hands3d = toGroup(B.holdingHands(), { material: shadowOnly, receive: false });
  holder.add(hands3d);
  {
    // Corners in plate space, mapped from the picture with the game camera (start of a run).
    const TL = new THREE.Vector3(-244.1, -71.9, 30.2), TR = new THREE.Vector3(244.1, -71.9, 30.2), BL = new THREE.Vector3(-244.1, -174, -250.4);
    const BR = TR.clone().add(BL).sub(TL);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...TL.toArray(), ...TR.toArray(), ...BL.toArray(), ...BR.toArray()], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    // Two layers: the palm skin under the rim (drawn first, hidden wherever the plate is, and
    // reaching up behind the rim so hand and plate always meet), then everything else on top.
    const layer = (file, order, underPlate) => {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      if (underPlate) Object.assign(mat, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.KeepStencilOp });
      const quad = new THREE.Mesh(g, mat); quad.renderOrder = order; quad.frustumCulled = false; quad.visible = false;
      holder.add(quad);
      new THREE.TextureLoader().load(file, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        mat.map = tex; mat.needsUpdate = true; quad.visible = true;
      });
    };
    layer('img/HandsUnder.webp', 19, true);
    layer('img/Hands.webp', 20, false);
  }
  const table = new THREE.Group(); table.position.z = -120; scene.add(table);
  table.add(toGroup(B.tablecloth(650, 50, -2.4), { cast: false }));
  table.add(toGroup(B.tableDecor(-2.4)));
  const decor = [];
  function ensureDecor(z) {
    const need = Math.max(1, Math.ceil((z + 1200) / 420) + 1);
    while (decor.length < need) { const g = toGroup(B.decorChunk(decor.length, 420), { cast: false }); scene.add(g); decor.push(g); }
  }
  ensureDecor(0);

  // ------------------------------------------------------------- camera (side view, gentle drift)
  const Cam = {
    // Customer's eyes: looking down at the plate held in both hands.
    azimuth: 0, minWidth: 300, dist: 620, bottomZ: -62,
    focus: new THREE.Vector3(0, 0, 150), tFocus: new THREE.Vector3(0, 0, 150), width: 330, tWidth: 330, pitch: -20, tPitch: -20, shake: 0, t: 0,
    aspect() { return Math.max(0.2, stage.clientWidth / Math.max(1, stage.clientHeight)); },
    fit(topZ, cx, pitch) {
      const h = topZ - this.bottomZ;
      this.tWidth = Math.max(this.minWidth, h * this.aspect());
      this.tFocus.set(cx * 0.5, 0, this.bottomZ + h * 0.5); this.tPitch = pitch;
    },
    menu(snap) { this.fit(330, 0, -24); this.tFocus.z -= 70; if (snap) this.snap(); }, // plate sits between title and card
    play(topZ, cx, snap) { this.fit(topZ + T.hang + 40 + T.rope * 0.75, cx, -20); if (snap) this.snap(); },
    reveal(h) { this.fit(h + 150, 0, -18); },
    snap() { this.focus.copy(this.tFocus); this.width = this.tWidth; this.pitch = this.tPitch; },
    update(dt) {
      this.t += dt;
      const k = 1 - Math.exp(-2.6 * dt);
      this.focus.lerp(this.tFocus, k); this.width += (this.tWidth - this.width) * k; this.pitch += (this.tPitch - this.pitch) * k;
      this.shake *= Math.exp(-5 * dt);
      const yaw = (90 + this.azimuth + 1.5 * Math.sin(this.t * 0.5)) * Math.PI / 180, pitch = this.pitch * Math.PI / 180;
      const f = new THREE.Vector3(Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch));
      camera.position.copy(this.focus).addScaledVector(f, -this.dist);
      if (this.shake > 0.01) camera.position.add(new THREE.Vector3((Math.random() * 2 - 1) * this.shake * 5, 0, (Math.random() * 2 - 1) * this.shake * 5));
      camera.aspect = this.aspect();
      const htan = (this.width / 2) / this.dist;
      camera.fov = 2 * Math.atan(htan / camera.aspect) * 180 / Math.PI;
      camera.updateProjectionMatrix();
      camera.lookAt(this.focus);
      key.target.position.copy(this.focus); key.position.copy(this.focus).addScaledVector(keyDir, -1000);
    },
  };

  // ------------------------------------------------------------- ingredient
  class Piece {
    constructor(kind, seed, eyes) {
      this.kind = kind;
      this.params = { seed, eyes, face: [0.16, -0.99], melt: kind === K.Cheese ? 0 : 1, flutter: 0, phase: 0 };
      this.full = B.buildIngredient(kind, this.params);
      this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; this.mesh = null; scene.add(this.root);
      this.vel = new THREE.Vector3(); this.spin = 0; this.fallT = 0; this.tilt = 0; this.grade = null; this.resting = false; this.restingTime = 0;
      this.stackOff = 0; this.hop = -1; this.hopK = 1; this.anim = -1; this.animAcc = 0; this.lx = 0; this.lz = 0;
      this.rebuild();
    }
    get height() { return B.STACK[this.kind]; }
    rebuild() {
      if (this.mesh) { this.root.remove(this.mesh); disposeGroup(this.mesh); }
      this.mesh = toGroup(this.full); this.root.add(this.mesh);
    }
    land(strength) { this.hop = 0; this.hopK = strength; if (this.kind === K.Cheese || this.kind === K.Lettuce) { this.anim = 0; this.animAcc = 1; } }
    destroy() { if (this.root.parent) this.root.parent.remove(this.root); if (this.mesh) disposeGroup(this.mesh); this.dead = true; }
    // Placed-layer animation (hop, cheese melt, lettuce flutter) in tower-local space.
    updatePlaced(dt) {
      if (this.hop >= 0) { this.hop += dt; if (this.hop > 0.7) this.hop = -1; }
      if (this.anim >= 0) {
        this.anim += dt; this.animAcc += dt;
        const dur = this.kind === K.Cheese ? 0.55 : 0.8, done = this.anim >= dur;
        if (this.animAcc >= 1 / 30 || done) {
          this.animAcc = 0; const t = Math.min(1, this.anim / dur);
          if (this.kind === K.Cheese) this.params.melt = 1 - (1 - t) * (1 - t); else { this.params.flutter = 1 - t; this.params.phase = this.anim * 24; }
          this.full = B.buildIngredient(this.kind, this.params); this.rebuild();
          if (done) this.anim = -1;
        }
      }
      let z = this.lz + this.stackOff;
      if (this.hop >= 0) z += 3.5 * this.hopK * Math.exp(-5 * this.hop) * Math.abs(Math.sin(this.hop * 13));
      this.root.position.set(this.lx, 0, z);
    }
    // A missed piece tumbles like a real object: it cannot pass through the tower, the plate or the
    // table. It bounces, slides and settles flat on whatever it lands on.
    updateFalling(dt) {
      if (this.resting) {
        // Pieces stay where they settled; on the plate they move with the hands.
        if (this.onPlate) this.root.position.set(holder.position.x + this.ox, 0, holder.position.z + this.oz);
        return;
      }
      this.fallT += dt;
      const pos = this.root.position, R = this.radius || (this.radius = Math.min(60, B.naturalHalfX(this.full))), h = this.height;
      this.vel.z -= T.gravity * dt;
      pos.addScaledVector(this.vel, dt);
      this.root.rotation.y += this.spin * dt;
      this.root.rotation.x *= Math.exp(-5 * dt);
      // Keep clear of the burger tower (a solid column above the plate).
      const top = Tower.top(), clear = 50 + R * 0.85;
      if (pos.z < top.z + 2 && pos.z + h > holder.position.z && Math.abs(pos.x - top.x) < clear) {
        const sgn = Math.sign(pos.x - top.x) || 1;
        pos.x = top.x + sgn * clear;
        if (Math.sign(this.vel.x) !== sgn) this.vel.x = -this.vel.x * 0.4;
        this.vel.x += sgn * 40; this.spin += sgn * -1.2;
      }
      // Lowest point of the tilted disc and the surface under it (plate top or tablecloth).
      const a = this.root.rotation.y, sa = Math.sin(a), ca = Math.cos(a);
      let lowZ = Infinity, lowX = pos.x;
      for (const cx of [-R, R]) for (const cz of [0, h]) {
        const wz = -cx * sa + cz * ca; if (wz < lowZ) { lowZ = wz; lowX = pos.x + cx * ca + cz * sa; }
      }
      // Whatever is under it: the plate, the table, or another piece that already settled there.
      let surf = surfaceZ(lowX), support = null;
      for (const f of falling) {
        if (f === this || !f.resting || f.dead) continue;
        const t = f.root.position.z + f.topOff;
        if (Math.abs(lowX - f.root.position.x) < (f.radius || 40) * 0.9 && t > surf && pos.z + lowZ > t - 22) { surf = t; support = f; }
      }
      if (pos.z + lowZ <= surf) {
        pos.z += surf - (pos.z + lowZ);
        if (this.vel.z < 0) {
          const hard = -this.vel.z;
          this.vel.z = hard > 140 ? hard * 0.3 : 0;
          this.vel.x *= 0.72;
          if (hard > 220 && this.fallT > 0.15) Sound.play('Drop', 0.8 + Math.random() * 0.2, Math.min(0.8, hard / 900));
        }
        // Resting on the plate with its middle past the rim? It tips over the edge and slides off.
        const dc = pos.x - holder.position.x, overEdge = !support && Math.abs(lowX - holder.position.x) <= 100 && Math.abs(dc) > 92;
        if (overEdge) { const sg = Math.sign(dc); this.vel.x += sg * 320 * dt; this.spin += sg * 7 * dt; }
        // Gravity tips it towards lying flat (the nearest multiple of pi).
        const target = Math.round(a / Math.PI) * Math.PI;
        this.spin = this.spin * Math.exp(-6 * dt) + (overEdge ? 0 : (target - a) * 9 * dt * 8);
        if (!overEdge) this.vel.x *= Math.exp(-3.5 * dt);
        if (!overEdge && Math.abs(this.vel.z) < 1 && Math.abs(this.vel.x) < 6 && Math.abs(target - a) < 0.02) {
          this.root.rotation.y = target; this.root.rotation.x = 0; this.settle(support ? support.onPlate : Math.abs(lowX - holder.position.x) <= 100);
        }
      }
      if (this.fallT > 6) this.settle(Math.abs(pos.x - holder.position.x) <= 100);
    }
    settle(onPlate) {
      const pos = this.root.position;
      this.resting = true; this.restingTime = 0; this.vel.set(0, 0, 0); this.spin = 0;
      this.topOff = Math.cos(this.root.rotation.y) > 0 ? this.height : 0; // upside down: its top is its origin
      this.onPlate = onPlate; this.ox = pos.x - holder.position.x; this.oz = pos.z - holder.position.z;
    }
  }

  // ------------------------------------------------------------- tower (leans and sways around its base)
  const towerGroup = new THREE.Group(); holder.add(towerGroup);
  // Height of whatever is under world X: the plate (follows the hands) or the tablecloth.
  function surfaceZ(x) {
    const r = Math.abs(x - holder.position.x);
    if (r > 100) return T.tableZ;
    const top = r < 68 ? 0 : r < 88 ? (r - 68) / 20 * 3.6 : 3.6 + (r - 88) / 11 * 3.3;
    return holder.position.z + top;
  }
  const Tower = {
    layers: [], topLocalZ: 0, topLocalX: 0, wobble: 0, angle: 0, jt: -1, js: 1, toppling: 0, topVel: 0,
    clear() {
      for (const l of this.layers) l.destroy();
      this.layers = []; this.topLocalZ = 0; this.topLocalX = 0; this.wobble = 0; this.angle = 0; this.jt = -1; this.toppling = 0; this.topVel = 0; this.tt = 0;
      towerGroup.rotation.set(0, 0, 0);
    },
    add(p, lx, lz) {
      towerGroup.add(p.root); p.root.rotation.set(0, 0, 0); p.lx = lx; p.lz = lz; p.root.position.set(lx, 0, lz);
      this.layers.push(p); this.topLocalZ = lz + p.height; this.topLocalX = lx;
    },
    com() { // horizontal centre of mass of everything above the base bun
      if (this.layers.length < 2) return 0;
      let m = 0, s = 0; for (let i = 1; i < this.layers.length; i++) { const w = this.layers[i].height + 2; m += w; s += w * this.layers[i].lx; }
      return s / m;
    },
    lean() { return Math.max(-0.03, Math.min(0.03, this.com() * 0.0005)); },
    toWorld(x, z) { const a = this.angle, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; },
    toLocal(x, z) { const a = this.angle, c = Math.cos(a), s = Math.sin(a); return [x * c - z * s, x * s + z * c]; },
    top() { const [x, z] = this.toWorld(this.topLocalX, this.topLocalZ); return { x: x + holder.position.x, z: z + holder.position.z }; },
    jiggle(s) { this.jt = 0; this.js = s; },
    // Toppling: the stack tips over its base, speeding up, then breaks apart and every layer
    // tumbles on its own with the speed it had in the falling stack.
    topple(dir) { this.toppling = dir >= 0 ? 1 : -1; this.topVel = 0.4; this.tt = 0; this.breakAt = 0.38 + Math.random() * 0.12; },
    collapse() {
      const w = this.toppling * this.topVel, dir = this.toppling, pieces = this.layers.splice(1); // the bottom bun stays on the plate
      this.toppling = 0; this.topVel = 0;
      const wp = new THREE.Vector3(), n = pieces.length;
      pieces.forEach((p, i) => {
        p.root.getWorldPosition(wp);
        const ox = wp.x - holder.position.x, oz = wp.z - holder.position.z, k = n > 1 ? i / (n - 1) : 1;
        scene.add(p.root); p.root.position.copy(wp); p.root.rotation.set(0, this.angle, 0);
        // Rigid-body velocity about the base, plus a little scatter (upper layers slide further).
        p.vel.set(w * oz + dir * (20 + 60 * k) + (Math.random() - 0.5) * 50, 0, -w * ox + Math.random() * 60);
        p.spin = w * (0.6 + Math.random() * 0.8) + (Math.random() - 0.5) * 3;
        p.fallT = 0; p.resting = false; p.hop = -1; p.anim = -1; p.stackOff = 0; p.radius = 0;
        falling.push(p);
      });
      this.angle = 0; towerGroup.rotation.y = 0;
      const b = this.layers[this.layers.length - 1];
      this.topLocalZ = b ? b.lz + b.height : 0; this.topLocalX = b ? b.lx : 0;
    },
    update(dt) {
      if (this.toppling) {
        this.tt += dt; this.topVel += 3.2 * dt; this.angle += this.toppling * this.topVel * dt;
        if (this.tt >= this.breakAt) this.collapse();
      } else {
        this.wobble *= Math.exp(-0.25 * dt);
        this.angle = this.lean() + 0.012 * Math.min(4, this.wobble) * Math.sin(gameTime * 2.3);
      }
      towerGroup.rotation.y = this.angle;
      const jDone = this.jt >= 0.8;
      if (this.jt >= 0) this.jt += dt;
      const n = this.layers.length;
      for (let i = 0; i < n; i++) {
        const l = this.layers[i], d = n - 1 - i;
        if (this.jt >= 0 && d < 14) l.stackOff = jDone ? 0 : -2.4 * this.js * Math.exp(-5 * this.jt) * Math.sin(this.jt * 20 - d * 0.55) * (1 - d / 14);
        l.updatePlaced(dt);
      }
      if (jDone) this.jt = -1;
    },
  };

  // ------------------------------------------------------------- crane (rope, hook, pendulum)
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.8 });
  const hookMat = new THREE.MeshStandardMaterial({ color: 0xe879ad, roughness: 0.35, metalness: 0.1 });
  const ropeGeo = new THREE.CylinderGeometry(1.1, 1.1, 1, 8); ropeGeo.rotateX(Math.PI / 2); ropeGeo.translate(0, 0, -0.5);
  const crane = new THREE.Group(); scene.add(crane);
  const rope = new THREE.Mesh(ropeGeo, ropeMat); crane.add(rope);
  const hook = new THREE.Group(); crane.add(hook);
  {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 1.3, 8, 20), hookMat); ring.rotation.x = Math.PI / 2; ring.position.z = 4; hook.add(ring);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(16, 3.2, 2.6), hookMat); bar.position.z = 0.8; hook.add(bar);
  }
  const Crane = {
    px: 0, pz: 600, theta: 0, omega: 0, phase: 0, period: T.periodStart, piece: null, drop: 0, lift: 0, hic: 0, hiccups: false, radius0: T.rope + 14,
    attach(piece, period, hiccups, dir) {
      this.piece = piece; this.period = period; this.hiccups = hiccups; this.hic = 0.6;
      this.phase = dir > 0 ? 0 : Math.PI; this.drop = 1; this.lift = 0;
    },
    release() {
      const p = this.piece; this.piece = null; this.lift = 0.001;
      const r = this.radius0, s = Math.sin(this.theta), c = Math.cos(this.theta);
      p.vel.set(r * this.omega * c, 0, r * this.omega * s);
      p.spin = -this.omega * 0.7;
      return p;
    },
    update(dt, topX, topZ) {
      this.px += (topX - this.px) * (1 - Math.exp(-2 * dt));
      const h = this.piece ? this.piece.height : 10;
      const pzTarget = topZ + T.hang + h + 4 + T.rope;
      this.pz += (pzTarget - this.pz) * (1 - Math.exp(-3 * dt));
      const w = 2 * Math.PI / this.period;
      this.phase += w * dt;
      const swingAmp = LEVELS[Game.difficulty].swing;
      this.theta = swingAmp * Math.sin(this.phase); this.omega = swingAmp * w * Math.cos(this.phase);
      let hicZ = 0;
      if (this.piece && this.hiccups) {
        const before = this.hic; this.hic += dt;
        if (before < 1.15 && this.hic >= 1.15) Game.onHiccup(this.piece);
        if (this.hic >= 1.45) this.hic = 0;
        if (this.hic >= 1.15) hicZ = 12 * Math.sin(Math.min(1, (this.hic - 1.15) / 0.3) * Math.PI);
      }
      if (this.drop > 0) this.drop = Math.max(0, this.drop - dt / 0.5);
      if (this.lift > 0) this.lift = Math.min(1, this.lift + dt / 0.4);
      const yOff = 280 * Math.pow(this.drop, 2) + 300 * this.lift;
      const s = Math.sin(this.theta), c = Math.cos(this.theta), pz = this.pz + yOff, len = T.rope - hicZ;
      this.radius0 = T.rope + h + 4;
      const ax = this.px + len * s, az = pz - len * c;
      rope.position.set(this.px, 0, pz); rope.scale.set(1, 1, len); rope.rotation.set(0, -this.theta, 0);
      hook.position.set(ax, 0, az); hook.rotation.set(0, -this.theta, 0);
      if (this.piece) {
        this.piece.root.position.set(ax + (h + 4) * s, 0, az - (h + 4) * c);
        // Tip the face towards the camera so flat ingredients read clearly while hanging.
        this.piece.tilt = HANG_TILT; this.piece.root.rotation.set(HANG_TILT, -this.theta, 0);
      }
    },
    // Where would the piece land if released now? (used by the demo player)
    predictLandingX(topZ) {
      const r = this.radius0, s = Math.sin(this.theta), c = Math.cos(this.theta);
      const x0 = this.px + r * s, z0 = this.pz - r * c, vx = r * this.omega * c, vz = r * this.omega * s;
      const dz = z0 - topZ; if (dz < 0) return null;
      const t = (vz + Math.sqrt(vz * vz + 2 * T.gravity * dz)) / T.gravity;
      return x0 + vx * t;
    },
  };

  // ------------------------------------------------------------- landing guide
  // A small marker on top of the burger showing where the piece would land if released now:
  // gold = perfect spot, white = caught, red = it would miss. Always on in Easy; in Medium and
  // Hard it only teaches the first few drops.
  const Guide = (() => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    const dotMat = mat.clone();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.RingGeometry(15, 21, 48), mat), new THREE.Mesh(new THREE.CircleGeometry(4.5, 24), dotMat));
    g.renderOrder = 5; g.children.forEach((m) => { m.renderOrder = 5; });
    scene.add(g);
    const GOLD = new THREE.Color(0xFFC94A), WHITE = new THREE.Color(0xFFFFFF), RED = new THREE.Color(0xE65D55);
    let alpha = 0;
    return {
      update(dt) {
        const lv = LEVELS[Game.difficulty], top = Tower.top();
        const want = Game.state === 'playing' && Crane.piece && Crane.drop === 0 && Game.layers < lv.guide;
        const pred = want ? Crane.predictLandingX(top.z) : null;
        alpha += ((pred !== null ? 1 : 0) - alpha) * (1 - Math.exp(-10 * dt));
        g.visible = alpha > 0.02;
        if (!g.visible) return;
        if (pred !== null) {
          const d = Math.abs(pred - top.x);
          const col = d <= T.perfect ? GOLD : d <= lv.catch ? WHITE : RED;
          mat.color.copy(col); dotMat.color.copy(col);
          g.position.set(Math.max(top.x - 120, Math.min(top.x + 120, pred)), 0, top.z + 0.8);
        }
        mat.opacity = 0.85 * alpha; dotMat.opacity = 0.95 * alpha;
      },
    };
  })();

  // ------------------------------------------------------------- effects
  const effects = [];
  const CONFETTI = [0xF5A6C8, 0xE879AD, 0xFFD6E7, 0xFFC94A, 0x78B85A, 0xA8E6CF, 0xCDB4F0, 0xFFFFFF].map(B.hex);
  const unlitVC = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  function confetti(pos, count, power, size = 3.5) {
    const n = Math.min(70, count), pcs = [];
    const geo = new THREE.BufferGeometry(), P = new Float32Array(n * 12), C = new Float32Array(n * 12), I = [];
    for (let i = 0; i < n; i++) {
      const d = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 0.8 - 0.6, 0.5 + Math.random() * 0.8).normalize();
      const col = CONFETTI[(Math.random() * CONFETTI.length) | 0];
      pcs.push({ p: new THREE.Vector3(), v: d.multiplyScalar(power * (0.55 + Math.random() * 0.45)), axis: new THREE.Vector3().randomDirection(), a: Math.random() * 6.28, spin: 6 + Math.random() * 8, s: size * (0.7 + Math.random() * 0.6) });
      for (let k = 0; k < 4; k++) C.set(col, i * 12 + k * 3);
      I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.BufferAttribute(C, 3)); geo.setIndex(I);
    const mesh = new THREE.Mesh(geo, unlitVC); mesh.position.copy(pos); mesh.frustumCulled = false; scene.add(mesh);
    const q = new THREE.Quaternion(), u = new THREE.Vector3(), v = new THREE.Vector3();
    effects.push({ age: 0, update(dt) {
      this.age += dt; if (this.age > 1.7) { scene.remove(mesh); geo.dispose(); return false; }
      const fade = 1 - Math.min(1, Math.max(0, (this.age - 1.3) / 0.4)), drag = Math.exp(-2.2 * dt);
      pcs.forEach((c, i) => {
        c.v.multiplyScalar(drag); c.v.z -= 520 * dt; c.v.x += Math.sin(this.age * 9 + c.spin) * 60 * dt; c.p.addScaledVector(c.v, dt); c.a += c.spin * dt;
        q.setFromAxisAngle(c.axis, c.a); u.set(c.s * fade, 0, 0).applyQuaternion(q); v.set(0, c.s * 0.6 * fade, 0).applyQuaternion(q);
        const o = i * 12, p = c.p;
        P[o] = p.x - u.x - v.x; P[o + 1] = p.y - u.y - v.y; P[o + 2] = p.z - u.z - v.z;
        P[o + 3] = p.x + u.x - v.x; P[o + 4] = p.y + u.y - v.y; P[o + 5] = p.z + u.z - v.z;
        P[o + 6] = p.x + u.x + v.x; P[o + 7] = p.y + u.y + v.y; P[o + 8] = p.z + u.z + v.z;
        P[o + 9] = p.x - u.x + v.x; P[o + 10] = p.y - u.y + v.y; P[o + 11] = p.z - u.z + v.z;
      });
      geo.attributes.position.needsUpdate = true; return true;
    } });
  }
  function pulseRing(pos, radius) {
    const g = toGroup(B.pulseRing(radius, 2.4, B.hex(0xFFD6E7)), { material: unlitVC, cast: false, receive: false });
    g.position.copy(pos); scene.add(g);
    effects.push({ age: 0, update(dt) {
      this.age += dt; const t = Math.min(1, this.age / 0.45);
      if (t >= 1) { scene.remove(g); disposeGroup(g); return false; }
      const e = 1 + 0.75 * (1 - (1 - t) * (1 - t)); g.scale.set(e, e, Math.max(0.05, 1 - t)); return true;
    } });
  }

  // ------------------------------------------------------------- UI helpers
  const screens = { menu: $('menu'), hud: $('hud'), pause: $('pause'), over: $('over') };
  const show = (name, on) => { screens[name].hidden = !on; };
  function popup(text, world, color = '#FFFFFF', scale = 1) {
    const v = new THREE.Vector3(world[0], world[1], world[2]).project(camera);
    if (v.z > 1) return;
    const el = document.createElement('div');
    el.className = 'popup' + (scale >= 1.2 ? ' big' : '');
    el.textContent = text;
    const o = color.toUpperCase() === '#FFFFFF' ? 'var(--pink-deep)' : 'var(--white)';
    const x = Math.min(84, Math.max(16, (v.x + 1) * 50)), y = Math.min(92, Math.max(24, (1 - v.y) * 50));
    el.style.cssText = `left:${x}%;top:${y}%;color:${color};font-size:calc(${56 * scale}cqw / 10.8);` +
      `text-shadow:0.4cqw 0.4cqw 0 ${o},-0.4cqw 0.4cqw 0 ${o},0.4cqw -0.4cqw 0 ${o},-0.4cqw -0.4cqw 0 ${o},0 0.55cqw 0 ${o},0 -0.55cqw 0 ${o},0.55cqw 0 0 ${o},-0.55cqw 0 0 ${o}`;
    el.addEventListener('animationend', () => el.remove());
    $('popups').appendChild(el);
  }
  const COLORS = { deep: '#E879AD', white: '#FFFFFF', cheese: '#FFC94A', lettuce: '#78B85A', tomato: '#E65D55', raspberry: '#C9558C', orange: '#F29A4A' };
  const HEART = '<svg viewBox="0 0 32 30" aria-hidden="true"><path d="M16 29 C6 21 1 15.5 1 9.5 C1 4.8 4.6 1 9.2 1 C12.2 1 14.6 2.7 16 5.2 C17.4 2.7 19.8 1 22.8 1 C27.4 1 31 4.8 31 9.5 C31 15.5 26 21 16 29Z" fill="#E65D55" stroke="#FFFFFF" stroke-width="2.4"/></svg>';
  function renderHearts(n, lostIndex) {
    const box = $('hearts'); box.innerHTML = '';
    for (let i = 0; i < T.hearts; i++) {
      box.insertAdjacentHTML('beforeend', HEART);
      const svg = box.lastElementChild;
      if (i >= n) svg.classList.add('lost');
      if (i === lostIndex) svg.classList.add('pop');
    }
  }
  function setScore(n) { const el = $('score'); el.textContent = n; el.classList.remove('bump'); void el.offsetWidth; if (n > 0) el.classList.add('bump'); after(0.05, () => el.classList.remove('bump')); }
  function refreshBest() {
    $('hudBest').textContent = Game.best;
    const lv = LEVELS[Game.difficulty].label;
    $('menuBest').textContent = Game.best > 0 ? `Best on ${lv[0] + lv.slice(1).toLowerCase()}: ${Game.best}` : 'Tap PLAY to start';
  }
  function refreshAudioUi() {
    const any = save.music || save.sfx;
    $('soundIcon').src = any ? 'img/SoundOn.png' : 'img/SoundOff.png';
    $('musicIcon').src = save.music ? 'img/MusicOn.png' : 'img/MusicOff.png';
    $('sfxIcon').src = save.sfx ? 'img/SoundOn.png' : 'img/SoundOff.png';
    $('musicBtn').classList.toggle('off', !save.music); $('musicBtn').classList.toggle('light', save.music);
    $('sfxBtn').classList.toggle('off', !save.sfx); $('sfxBtn').classList.toggle('light', save.sfx);
  }

  // ------------------------------------------------------------- game manager
  const falling = [];
  const Game = {
    state: 'menu', difficulty: save.level, bestAtStart: 0,
    get best() { return save.bests[this.difficulty] || 0; },
    set best(v) { save.bests[this.difficulty] = v; }, flying: null, seq: new B.Sequencer(),
    score: 0, layers: 0, combo: 0, bestCombo: 0, perfects: 0, hearts: T.hearts, endReason: '',
    nextDir: 1, hiccups: false, tapped: false, acceptAt: 0, runSeed: 1, newBestRun: false,

    setState(s) {
      this.state = s;
      show('menu', s === 'menu'); show('hud', s === 'playing' || s === 'paused' || s === 'sequence'); show('pause', s === 'paused'); show('over', s === 'over');
      $('pauseBtn').style.visibility = s === 'playing' ? 'visible' : 'hidden';
      $('tapHint').hidden = !(s === 'playing' && !this.tapped);
      crane.visible = s === 'playing' || s === 'paused';
      Backdrop.use(s !== 'menu');
    },
    resetTower() {
      if (Crane.piece) { Crane.piece.destroy(); Crane.piece = null; }
      if (this.flying) { this.flying.destroy(); this.flying = null; }
      for (const f of falling) f.destroy(); falling.length = 0;
      Tower.clear();
      const base = new Piece(K.BottomBun, 7, false); Tower.add(base, 0, 0);
    },
    toMenu() {
      clearTimers(); paused = false; this.resetTower(); Cam.menu(false); Sound.duck(false);
      this.setState('menu'); refreshBest();
    },
    start() {
      clearTimers(); paused = false; this.resetTower();
      this.runSeed = (Math.random() * 0xffffffff) >>> 0 || 1; this.seq.reset(this.runSeed);
      this.score = 0; this.layers = 0; this.combo = 0; this.bestCombo = 0; this.perfects = 0; this.hearts = T.hearts;
      this.bestAtStart = this.best; this.newBestRun = false; this.tapped = false; this.hiccups = false; this.nextDir = 1;
      $('levelBadge').textContent = LEVELS[this.difficulty].label;
      this.acceptAt = gameTime + 0.45;
      Crane.px = 0; Crane.pz = Tower.topLocalZ + 600;
      Cam.play(Tower.topLocalZ, 0, false); Sound.duck(false);
      this.setState('playing'); setScore(0); renderHearts(this.hearts, -1); $('combo').hidden = true; refreshBest();
      this.spawn();
    },
    pause() { if (this.state !== 'playing') return; paused = true; Sound.duck(true); this.setState('paused'); },
    resume() { if (this.state !== 'paused') return; paused = false; this.acceptAt = gameTime + 0.15; Sound.duck(false); this.setState('playing'); },
    back() { if (this.state === 'playing') this.pause(); else if (this.state === 'paused') this.resume(); else if (this.state === 'over') this.toMenu(); },
    period() { return Math.max(T.periodMin, T.periodStart - T.periodPerLayer * this.layers) * LEVELS[this.difficulty].period; },
    spawn() {
      if (this.state !== 'playing') return;
      const layer = this.layers + 1, kind = this.seq.next(layer, { doubleDeckerEvery: T.doubleDeckerEvery });
      // Ingredients never get faces (no googly eyes) in game.
      const p = new Piece(kind, (this.runSeed * 131 + layer * 7919) >>> 0, false);
      Crane.attach(p, this.period(), this.hiccups, this.nextDir); this.nextDir = -this.nextDir;
      this.hiccups = false;
    },
    tap() {
      if (this.state !== 'playing' || !Crane.piece || Crane.drop > 0.25 || gameTime < this.acceptAt) return;
      this.tapped = true; $('tapHint').hidden = true;
      const p = this.flying = Crane.release(); p.prevZ = p.root.position.z;
      // Where would it land on its own? Over the plate counts as a catch.
      const top = Tower.top(), pos = p.root.position, dz = pos.z - top.z;
      const tf = dz > 0 ? (p.vel.z + Math.sqrt(p.vel.z * p.vel.z + 2 * T.gravity * dz)) / T.gravity : 0;
      const pred = pos.x + p.vel.x * tf;
      const level = LEVELS[this.difficulty];
      if (tf > 0 && Math.abs(pred - top.x) <= level.catch) {
        const raw = pred - top.x, ad = Math.abs(raw);
        p.grade = ad <= T.perfect ? 'perfect' : ad <= T.yummy ? 'yummy' : 'wobbly';
        const off = p.grade === 'perfect' ? 0 : Math.sign(raw) * Math.min(ad * 0.45, T.maxOffset);
        p.vel.x += (top.x + off - pred) / tf; // gentle steering onto the burger
      }
      Sound.play('Drop', 1.15, 0.6);
    },
    updateFlying(dt) {
      const p = this.flying; if (!p) return;
      // Integrate the same ballistic path used by tap()'s landing prediction.
      p.root.position.z += p.vel.z * dt - 0.5 * T.gravity * dt * dt;
      p.root.position.x += p.vel.x * dt;
      p.vel.z -= T.gravity * dt;
      p.root.rotation.y += p.spin * dt; p.spin *= Math.exp(-2 * dt);
      p.tilt *= Math.exp(-7 * dt); p.root.rotation.x = p.tilt;
      const top = Tower.top(), z = p.root.position.z;
      if (p.prevZ > top.z && z <= top.z) {
        const dx = p.root.position.x - top.x;
        if (p.grade && Math.abs(dx) <= LEVELS[this.difficulty].catch + 12) {
          p.root.position.x = top.x + Math.max(-T.maxOffset, Math.min(T.maxOffset, dx));
          p.root.position.z = top.z;
          this.flying = null; this.land(p, dx, top); return;
        }
        // Missed the plate: if it clips the burger's edge it bounces off sideways.
        if (Math.abs(dx) < 50 + 45) {
          const sgn = Math.sign(dx) || 1;
          p.vel.x = sgn * Math.max(Math.abs(p.vel.x) * 0.6, 160); p.vel.z = Math.abs(p.vel.z) * 0.2 + 60; p.spin = -sgn * 5;
          Sound.play('Boing', 1.4, 0.5);
        }
        this.flying = null; p.fallT = 0; if (!p.spin) p.spin = (p.vel.x >= 0 ? -1 : 1) * 3; this.toss(p); this.miss(); return;
      }
      p.prevZ = z;
    },
    toss(p) {
      falling.push(p);
      // Keep the table tidy: only the most recent misses stay on it.
      const resting = falling.filter((f) => f.resting);
      if (resting.length > T.maxResting) { const old = resting[0]; old.destroy(); falling.splice(falling.indexOf(old), 1); }
    },
    land(p, dx, top) {
      const grade = p.grade || 'wobbly';
      const worldX = grade === 'perfect' ? top.x : p.root.position.x;
      const lx = grade === 'perfect' ? Tower.topLocalX : Tower.toLocal(worldX - holder.position.x, top.z - holder.position.z)[0];
      Tower.add(p, lx, Tower.topLocalZ);
      this.layers++;
      let pts = grade === 'perfect' ? 3 : grade === 'yummy' ? 2 : 1;
      if (grade === 'perfect') { this.combo++; this.perfects++; this.bestCombo = Math.max(this.bestCombo, this.combo); pts += Math.min(this.combo - 1, 3); }
      else this.combo = 0;
      const dd = p.kind === K.MiddleBun; if (dd) pts += T.doubleDeckerBonus;
      this.score += pts;
      Tower.wobble = Math.max(0, Tower.wobble + (grade === 'perfect' ? -0.6 : grade === 'yummy' ? 0.35 : 1.0));

      const t2 = Tower.top(), fx = new THREE.Vector3(t2.x, 0, t2.z), tl = [t2.x, 0, t2.z + 50];
      p.land(grade === 'perfect' ? 1.3 : 1); Tower.jiggle(grade === 'wobbly' ? 1.6 : grade === 'perfect' ? 1.0 : 1.2);
      Sound.play('Stack', 0.94 + Math.random() * 0.14);
      if (grade === 'perfect') {
        Sound.play('Perfect', 1 + 0.07 * Math.min(this.combo - 1, 8));
        pulseRing(new THREE.Vector3(t2.x, 0, t2.z - p.height + 1), 56);
        popup(this.combo >= 2 ? `PERFECT x${this.combo}! +${pts}` : `PERFECT! +${pts}`, tl, COLORS.deep, this.combo >= 3 ? 1.2 : 1);
        if (this.combo >= 3) confetti(fx.clone().add(new THREE.Vector3(0, -40, 10)), 18 + 4 * Math.min(this.combo, 6), 330);
      } else if (grade === 'yummy') {
        popup(`YUMMY! +${pts}`, tl, COLORS.lettuce, 1);
      } else {
        Sound.play('Boing', 1.2, 0.7); Cam.shake = 0.35;
        popup(`WOBBLY! +${pts}`, tl, COLORS.orange, 1);
      }
      if (dd) { Sound.play('Success'); popup(`DOUBLE DECKER! +${T.doubleDeckerBonus}`, [t2.x, 0, t2.z + 95], COLORS.cheese, 1.1); confetti(fx.clone().add(new THREE.Vector3(0, -40, 10)), 40, 380); }
      if (this.combo >= 2) { $('combo').textContent = `PERFECT STREAK x${this.combo}`; $('combo').hidden = false; } else $('combo').hidden = true;
      if (!this.newBestRun && this.bestAtStart > 0 && this.score > this.bestAtStart) {
        this.newBestRun = true; Sound.play('Fanfare'); popup('NEW BEST!', [t2.x, 0, t2.z + 130], COLORS.cheese, 1.4);
        confetti(fx.clone().add(new THREE.Vector3(0, -60, 60)), 60, 450, 4.5);
      }
      if (this.score > this.best) this.best = this.score;
      setScore(this.score); refreshBest(); ensureDecor(t2.z);
      if (this.layers % T.heartEvery === 0 && this.hearts < T.hearts) {
        this.hearts++; renderHearts(this.hearts, -1); Sound.play('Star', 1.2);
        popup('+1 HEART!', [t2.x, 0, t2.z + 150], COLORS.tomato, 1.1);
      }

      // Too much lean? The burger topples.
      if (Math.abs(Tower.com()) > T.toppleCom) { this.toppleOver(Tower.com()); return; }
      if (DEMO && DEMO_SURPRISES[this.layers]) this.surprise(DEMO_SURPRISES[this.layers]);
      else if (!DEMO && this.seq.surprise(this.layers)) this.surprise();
      after(0.25, () => this.spawn());
    },
    miss() {
      this.combo = 0; $('combo').hidden = true;
      this.hearts--; renderHearts(this.hearts, this.hearts);
      Sound.play('Fall'); Cam.shake = 0.8;
      const top = Tower.top();
      popup(this.hearts > 0 ? 'Oops! Missed!' : 'Oh no!', [top.x, 0, top.z + 70], COLORS.tomato, 1.15);
      if (this.hearts <= 0) { this.finale(); return; }
      after(0.9, () => this.spawn());
    },
    onHiccup(p) {
      if (this.state !== 'playing') return;
      Sound.play('Hiccup', 0.95 + Math.random() * 0.2);
      popup('hic!', [p.root.position.x, 0, p.root.position.z + 30], COLORS.raspberry, 0.8);
    },
    surprise(kind) {
      // Surprises: 2 = hiccups, 3 = burp (the old googly-eyes surprise is gone).
      const s = kind || 2 + ((Math.random() * 2) | 0);
      if (s === 2) this.hiccups = true;
      else { Tower.jiggle(2.4); Tower.wobble += 0.8; Cam.shake = 0.5; Sound.play('Burp', 0.9 + Math.random() * 0.2); popup('BURP!', [Tower.top().x, 0, Tower.top().z + 80], COLORS.lettuce, 1.3); }
    },
    // Out of hearts: crown the burger with its top bun, then show the whole tower.
    finale() {
      clearTimers(); this.dropHanging(); this.setState('sequence'); $('combo').hidden = true; this.endReason = 'Out of hearts';
      after(0.7, () => {
        const top = Tower.top(), bun = new Piece(K.TopBun, (this.runSeed + 99) >>> 0, false);
        bun.root.position.set(top.x, 0, top.z + 260);
        effects.push({ update: (dt) => {
          bun.vel.z -= T.gravity * dt; bun.root.position.addScaledVector(bun.vel, dt);
          const t = Tower.top();
          if (bun.root.position.z > t.z) return true;
          Tower.add(bun, Tower.topLocalX, Tower.topLocalZ); bun.land(1.8); Tower.jiggle(1.6); Sound.play('Boing');
          popup('Burger complete!', [t.x, 0, t.z + 60], COLORS.deep, 1.1);
          after(0.6, () => { ensureDecor(Tower.top().z); Cam.reveal(Tower.top().z); after(1.3, () => this.finish()); });
          return false;
        } });
      });
    },
    // Whatever is still hanging on the crane drops and tumbles like everything else.
    dropHanging() {
      const p = Crane.piece; if (!p) return;
      Crane.piece = null; p.vel.set(Crane.omega * Crane.radius0 * 0.5, 0, 0); p.spin = (Math.random() - 0.5) * 3; p.fallT = 0; this.toss(p);
    },
    toppleOver(com) {
      clearTimers(); this.dropHanging(); this.setState('sequence'); $('combo').hidden = true; this.endReason = 'Too wobbly, it toppled';
      Sound.play('Fall'); Sound.play('Boing', 0.8); Cam.shake = 1; Tower.topple(com);
      popup('TIMBER!', [Tower.top().x, 0, Tower.top().z + 70], COLORS.tomato, 1.3);
      after(1.1, () => { Cam.reveal(Math.max(60, Tower.topLocalZ)); after(1.6, () => this.finish()); });
    },
    finish() {
      const s = { score: this.score, layers: this.layers, perfects: this.perfects, bestCombo: this.bestCombo,
        stars: this.score >= T.threeStar ? 3 : this.score >= T.twoStar ? 2 : 1, newBest: this.score > this.bestAtStart && this.score > 0 };
      this.best = Math.max(this.best, s.score); s.best = this.best;
      save.best = Math.max(...LEVEL_IDS.map((id) => save.bests[id])); persist();
      // Creamy Bites: announce the finished run (score + level) for the platform adapter.
      if (!DEMO) window.dispatchEvent(new CustomEvent('burgertower:finish', { detail: { score: s.score, level: this.difficulty, layers: s.layers } }));
      this.setState('over'); Sound.duck(true);
      if (s.newBest) { Sound.play('Fanfare'); confetti(new THREE.Vector3(0, -80, Math.max(60, Tower.topLocalZ * 0.6)), 70, 520, 5); } else Sound.play('GameOver');
      showGameOver(s, this.endReason);
    },
  };

  function showGameOver(s, reason) {
    const titles = ['Yummy start!', 'Tasty tower!', 'Burger Master!'];
    $('overTitle').textContent = titles[Math.min(3, Math.max(1, s.stars)) - 1];
    $('overBest').textContent = `BEST  ${s.best}`;
    $('overStats').textContent = `${reason}  •  ${s.layers} layers  •  ${s.perfects} perfect  •  ${LEVELS[Game.difficulty].label}`;
    $('overMascot').src = s.stars >= 2 ? 'img/MascotCheer.png' : 'img/Mascot.png';
    $('ribbon').hidden = true;
    $('finalScore').textContent = '0';
    document.querySelectorAll('#over .stars img').forEach((im) => { im.classList.remove('show'); im.src = 'img/StarEmpty.png'; });
    OverAnim.t = 0; OverAnim.stars = 0; OverAnim.s = s;
  }
  const OverAnim = {
    t: 0, stars: 0, s: null,
    update(dt) {
      if (Game.state !== 'over' || !this.s) return;
      this.t += dt;
      const imgs = document.querySelectorAll('#over .stars img');
      while (this.stars < 3 && this.t >= 0.35 + 0.38 * this.stars) {
        const i = this.stars++, earned = i < this.s.stars, im = imgs[i];
        im.src = earned ? 'img/StarFilled.png' : 'img/StarEmpty.png'; im.classList.add('show');
        if (earned) Sound.play('Star', 1 + 0.15 * i);
      }
      if (this.s.newBest && this.t >= 0.35 + 0.38 * 3) $('ribbon').hidden = false;
      const k = Math.min(1, Math.max(0, (this.t - 0.2) / 0.9));
      $('finalScore').textContent = Math.round(this.s.score * (1 - (1 - k) * (1 - k)));
    },
  };

  // ------------------------------------------------------------- input
  const click = (fn, sound = true) => (e) => { e.stopPropagation(); Sound.unlock(); if (sound) Sound.play('Button'); fn(); };
  function selectLevel(id) {
    if (!LEVELS[id]) return;
    Game.difficulty = id; save.level = id; persist();
    document.querySelector('#levels').style.setProperty('--level-index', LEVEL_IDS.indexOf(id));
    for (const option of document.querySelectorAll('#levels [data-level]')) option.setAttribute('aria-pressed', String(option.dataset.level === id));
    $('levelHint').textContent = LEVELS[id].hint;
    refreshBest();
  }
  for (const button of document.querySelectorAll('#levels [data-level]')) {
    button.addEventListener('click', click(() => selectLevel(button.dataset.level)));
  }
  selectLevel(Game.difficulty);
  // Creamy Bites: small control surface for the platform adapter (pause / resume / restart).
  window.BurgerTower = {
    pause: () => Game.pause(),
    resume: () => Game.resume(),
    restart: () => Game.start(),
    get state() { return Game.state; },
  };
  $('playBtn').addEventListener('click', click(() => Game.start()));
  $('soundToggle').addEventListener('click', click(() => { const on = !(save.music || save.sfx); save.music = on; save.sfx = on; persist(); Sound.updateMusic(); refreshAudioUi(); }, false));
  $('pauseBtn').addEventListener('click', click(() => Game.pause()));
  $('resumeBtn').addEventListener('click', click(() => Game.resume()));
  $('restartBtn').addEventListener('click', click(() => Game.start()));
  $('homeBtn').addEventListener('click', click(() => Game.toMenu()));
  $('musicBtn').addEventListener('click', click(() => { save.music = !save.music; persist(); Sound.updateMusic(); refreshAudioUi(); }));
  $('sfxBtn').addEventListener('click', click(() => { save.sfx = !save.sfx; persist(); refreshAudioUi(); Sound.play('Button'); }, false));
  $('againBtn').addEventListener('click', click(() => Game.start()));
  $('overHomeBtn').addEventListener('click', click(() => Game.toMenu()));
  for (const b of document.querySelectorAll('button')) b.addEventListener('pointerdown', (e) => e.stopPropagation());
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('.modal')) return;
    Sound.unlock(); Game.tap();
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const go = e.code === 'Space' || e.code === 'Enter';
    // A focused button handles Enter/Space itself.
    if (go && e.target.closest && e.target.closest('button')) return;
    if (go && Game.state === 'playing') { e.preventDefault(); Sound.unlock(); Game.tap(); }
    else if (go && (Game.state === 'menu' || Game.state === 'over')) { e.preventDefault(); Sound.unlock(); Sound.play('Button'); Game.start(); }
    else if (go && Game.state === 'paused') { e.preventDefault(); Game.resume(); }
    else if (Game.state === 'menu' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      const i = LEVEL_IDS.indexOf(Game.difficulty) + (e.code === 'ArrowRight' ? 1 : -1);
      if (i >= 0 && i < LEVEL_IDS.length) { Sound.play('Button'); selectLevel(LEVEL_IDS[i]); }
    } else if (e.code === 'Escape' || e.code === 'KeyP') Game.back();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) Game.pause(); });

  // ------------------------------------------------------------- demo autoplayer (#demo)
  const Demo = {
    menuT: 0, err: 0, lastPred: null, started: false, wantMiss: false, aimT: 0,
    pick() {
      const L = Game.layers;
      this.aimT = 0;
      // A good run with every grade, a miss at layer 6, then misses from layer 16 to show the finale.
      this.wantMiss = L >= 16 || (L === 6 && Game.hearts === 3);
      const r = Math.random(), sg = Math.random() < 0.5 ? -1 : 1;
      this.err = L < 4 || r < 0.5 ? (Math.random() - 0.5) * 8 : r < 0.82 ? sg * (12 + Math.random() * 12) : sg * (30 + Math.random() * 20);
    },
    update(dt) {
      if (Game.state === 'menu') { this.menuT += dt; if (this.menuT > 2.4 && !this.started) { this.started = true; Game.start(); this.pick(); } return; }
      if (Game.state !== 'playing' || !Crane.piece || Crane.drop > 0.2 || gameTime < Game.acceptAt) { this.lastPred = null; return; }
      this.aimT += dt;
      const top = Tower.top(), pred = Crane.predictLandingX(top.z);
      if (pred === null) return;
      if (this.wantMiss) {
        // Let go at the far end of the swing, outside the plate.
        if (Math.abs(pred - Tower.top().x) > LEVELS[Game.difficulty].catch + 2 || this.aimT > 8) { Game.tap(); this.pick(); }
        return;
      }
      const target = top.x + this.err;
      if (this.lastPred !== null && (this.lastPred - target) * (pred - target) <= 0 && Math.abs(pred - target) < 25) { Game.tap(); this.pick(); this.lastPred = null; return; }
      this.lastPred = pred;
      if (this.aimT > 8) { this.err = 0; }
    },
  };

  // ------------------------------------------------------------- main loop
  function resize() { const w = stage.clientWidth, h = stage.clientHeight; if (w && h) { renderer.setSize(w, h, false); Backdrop.fitTo(w, h); } }
  new ResizeObserver(resize).observe(stage); resize();

  function step(dt) {
    if (!paused) {
      gameTime += dt;
      // Hands breathe: a small, slow bob of the plate (and everything on it).
      holder.position.set(1.4 * Math.sin(gameTime * 1.05), 0, 1.6 * Math.sin(gameTime * 1.6));
      for (let i = 0; i < timers.length; i++) if (timers[i].at <= gameTime) { const t = timers.splice(i--, 1)[0]; t.fn(); }
      Tower.update(dt);
      const top = Tower.top();
      if (crane.visible) Crane.update(dt, top.x, top.z);
      Guide.update(dt);
      Game.updateFlying(dt);
      for (let i = falling.length - 1; i >= 0; i--) { falling[i].updateFalling(dt); if (falling[i].dead) falling.splice(i, 1); }
      for (let i = effects.length - 1; i >= 0; i--) if (!effects[i].update(dt)) effects.splice(i, 1);
      if (Game.state === 'playing') Cam.play(top.z, top.x, false);
      Cam.update(dt);
      OverAnim.update(dt);
      if (DEMO) Demo.update(dt);
    }
    renderer.render(scene, camera);
  }
  let last = performance.now();
  function frame(now) { step(Math.min(0.05, (now - last) / 1000)); last = now; requestAnimationFrame(frame); }

  $('loading').remove();
  refreshAudioUi(); Game.toMenu(); Cam.menu(true); renderHearts(T.hearts, -1);
  window.BurgerGame = Game; // handy for debugging in the console
  window.BurgerDebug = { Tower, Crane, camera, holder };
  if (CAPTURE) {
    window.__burgerStep = (dt) => {
      step(dt);
      for (const a of document.getAnimations()) {
        if (a.playState === 'running') a.pause();
        a.currentTime = (a.currentTime || 0) + dt * 1000;
      }
    };
  } else requestAnimationFrame(frame);
})();
