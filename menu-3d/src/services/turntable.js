// Use the renderer's clock. Never start a second frame loop or catch up after
// a lost pose. The same 24-second turn works for WebXR and the printed card.
export const allowsMotion = () =>
  !globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export class Turntable {
  constructor(enabled = allowsMotion()) {
    this.enabled = enabled;
    this.hold();
  }
  hold(delay = 650) {
    this.last = null;
    this.delay = delay;
  }
  setPlaying(playing) {
    this.enabled = playing;
    this.hold(0);
  }
  step(now, touching = false) {
    if (!this.enabled || !Number.isFinite(now)) return 0;
    if (touching) {
      this.hold(1800);
      return 0;
    }
    const dt = now - (this.last ?? now);
    this.last = now;
    if (dt < 0 || dt > 200) {
      this.hold();
      return 0;
    }
    this.delay -= dt;
    if (this.delay >= 0) return 0;
    const speed = Math.min(1, -this.delay / 450);
    return (Math.min(dt, -this.delay) * speed * Math.PI) / 12000;
  }
}
