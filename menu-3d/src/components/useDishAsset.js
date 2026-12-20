import { useState } from "react";
import { preload } from "react-dom";
import { hasGLB } from "../services/ar";

// WebXR presents the loaded scene. Choose the light GLB before the first
// download so opening AR needs no asset swap or second tap.
export default function useDishAsset(item, android) {
  const [broken, setBroken] = useState(null);
  const mobile = item.android_glb_url;
  const valid = hasGLB({ model_glb_url: mobile }) && broken !== mobile;
  const useMobile = android && valid && mobile !== item.model_glb_url;
  const src = useMobile ? mobile : item.model_glb_url;
  // Start fetching while the lazy Model Viewer code is still downloading.
  if (android) preload(src, { as: "fetch", crossOrigin: "anonymous" });
  return {
    src,
    arItem: mobile && !valid ? { ...item, android_glb_url: null } : item,
    onMobileError: useMobile ? setBroken : null,
  };
}
