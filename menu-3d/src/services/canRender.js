// A browser can expose WebGL2 while denying every context (GPU blocklist).
let available;
export function canRender() {
  if (available === undefined) {
    available = false;
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      available = !!gl;
      gl?.getExtension?.("WEBGL_lose_context")?.loseContext();
    } catch {
      // Keep the on-demand, software-rendered GLB viewer.
    }
  }
  return available;
}
