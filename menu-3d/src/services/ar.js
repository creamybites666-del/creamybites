export function modes(item) {
  return item.model_usdz_url
    ? "webxr scene-viewer quick-look"
    : "webxr scene-viewer";
}
export function support(secure, capable, failed) {
  if (failed)
    return "AR couldn’t start. Check camera access and try your phone’s default browser. You can still explore in 3D.";
  if (!secure)
    return "AR needs an HTTPS connection. You can still explore in 3D.";
  if (!capable)
    return "AR is unavailable on this device or browser. You can still explore in 3D.";
  return "";
}
export function dishLink(origin, id) {
  const link = new URL("/menu", origin);
  link.searchParams.set("dish", id);
  return link.href;
}

// Scene Viewer retrieves the GLB independently of the signed-in browser.
export async function publicGlb(url, fetcher = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  let reader;
  try {
    const response = await fetcher(url, {
      credentials: "omit",
      cache: "no-store",
      headers: { Range: "bytes=0-11" },
      signal: controller.signal,
    });
    if (
      [401, 403].includes(response.status) ||
      response.headers.get("content-type")?.includes("text/html")
    )
      return "restricted";
    if (!response.ok || !response.body) return "unreachable";
    reader = response.body.getReader();
    const header = new Uint8Array(12);
    let pos = 0;
    while (pos < 12) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, 12 - pos);
      header.set(chunk, pos);
      pos += chunk.length;
    }
    const view = new DataView(header.buffer);
    return pos === 12 &&
      view.getUint32(0, true) === 0x46546c67 &&
      view.getUint32(4, true) === 2 &&
      view.getUint32(8, true) > 20
      ? "ready"
      : "invalid";
  } catch {
    return "unreachable";
  } finally {
    clearTimeout(timer);
    controller.abort();
    reader?.cancel().catch(() => {});
  }
}
export function nativeLink(origin, item) {
  const url = new URL(item.android_glb_url || item.model_glb_url, origin);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const back = dishLink(origin, item.id) + "#ar-unavailable";
  return (
    "intent://arvr.google.com/scene-viewer/1.2?mode=ar_only&resizable=false&file=" +
    encodeURIComponent(url.href) +
    "#Intent;scheme=https;package=com.google.ar.core;action=android.intent.action.VIEW;S.browser_fallback_url=" +
    encodeURIComponent(back) +
    ";end;"
  );
}

export function imageARAvailable(host) {
  return !!(
    host.isSecureContext &&
    host.navigator.mediaDevices?.getUserMedia &&
    host.Worker &&
    host.WebGL2RenderingContext &&
    host.WebAssembly
  );
}

export function hasGLB(item) {
  if (typeof item?.model_glb_url !== "string" || !item.model_glb_url.trim())
    return false;
  try {
    const url = new URL(item.model_glb_url, "https://menu.local/");
    return (
      ["http:", "https:"].includes(url.protocol) && /\.glb$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}
