// Model Viewer 4.4.0 exposes neither its hit-test ray nor its frame pass.
// Patch only the pinned source at build time. Never change navigator.xr.
export function injectCameraPass(code) {
  function replaceOnce(fragment, updated) {
    if (code.split(fragment).length !== 2)
      throw new Error(
        "Review Model Viewer WebXR integration after dependency change: " +
          fragment,
      );
    code = code.replace(fragment, updated);
  }
  replaceOnce(
    "requiredFeatures: [],",
    "requiredFeatures: this.presentedScene.element.hasAttribute('data-tabletop') ? ['hit-test'] : [],",
  );
  replaceOnce(
    "optionalFeatures: ['hit-test', 'dom-overlay', 'light-estimation']",
    `optionalFeatures: cameraFeatures(this.presentedScene.element,
      this.presentedScene.element.hasAttribute('data-tabletop') ?
        ['dom-overlay', 'anchors'] : ['hit-test', 'dom-overlay', 'light-estimation'])`,
  );
  replaceOnce(
    "this.threeRenderer.render(scene, scene.getCamera());",
    "renderCameraFrame(this.threeRenderer, scene, view, pose.views.length); this.tabletop?.drawn();",
  );
  replaceOnce(
    "this.xrMode = currentSession.interactionMode;",
    "this.xrMode = currentSession.interactionMode || XRMode.SCREEN_SPACE;",
  );
  replaceOnce(
    "const ray = this.placeOnWall === true ?",
    "const ray = this.placeOnWall === true || typeof XRRay !== 'function' || scene.element.hasAttribute('data-tabletop') ?",
  );
  replaceOnce(
    "currentSession\n            .requestHitTestSource({ space: viewerRefSpace, offsetRay: ray })",
    `const tabletop = this.xrMode === XRMode.SCREEN_SPACE && !this.placeOnWall &&
          scene.element.hasAttribute('data-tabletop');
        if (!tabletop) currentSession.requestHitTestSource({ space: viewerRefSpace, offsetRay: ray })`,
  );
  replaceOnce(
    "this.lastTick = performance.now();",
    `this.tabletop = tabletop ? new SurfacePlacement(this, viewerRefSpace, AR_SHADOW_INTENSITY) : null;
     this.lastTick = performance.now();`,
  );
  replaceOnce(
    "this.moveToFloor(frame);",
    "if (this.tabletop) this.tabletop.update(frame, time); else this.moveToFloor(frame);",
  );
  replaceOnce(
    "this.onSelectStart = (event) => {",
    "this.onSelectStart = (event) => {\n            if (this.tabletop && !this.tabletop.placed) return;",
  );
  replaceOnce(
    "this.goalPosition.y +=\n                this.placementBox.offsetHeight * this.presentedScene.scale.x;",
    "if (!this.tabletop) this.goalPosition.y += this.placementBox.offsetHeight * this.presentedScene.scale.x;",
  );
  replaceOnce(
    "let hit = null;\n                if (finger.results.length > 0)",
    `if (this.tabletop) return this.tabletop.drag(this.getTouchLocation());
                let hit = null;
                if (finger.results.length > 0)`,
  );
  replaceOnce(
    "box.update(delta, camera.position);",
    "box.update(delta, camera.position);\n        this.tabletop?.fitOutline(box);",
  );
  replaceOnce(
    "session\n                .requestHitTestSourceForTransientInput(",
    "if (session.requestHitTestSourceForTransientInput) session.requestHitTestSourceForTransientInput(",
  );
  replaceOnce(
    "this.transientHitTestSource = hitTestSource;\n            });",
    `if (this.currentSession === session) this.transientHitTestSource = hitTestSource;
                else hitTestSource?.cancel();
            }).catch(() => { /* Reposition still works without touch rays. */ });`,
  );
  replaceOnce(
    "postSessionCleanup() {",
    `postSessionCleanup() {
        this.tabletop?.dispose();
        this.tabletop = null;
        clearCameraPass(this.presentedScene);`,
  );
  return (
    'import {cameraFeatures, renderCameraFrame, clearCameraPass} from "/src/services/cameraPass.js";\n' +
    'import {SurfacePlacement} from "/src/services/surfacePlacement.js";\n' +
    code
  );
}
export default function cameraPlugin() {
  return {
    name: "creamy-bites-webxr-camera",
    enforce: "pre",
    transform(code, id) {
      if (
        id
          .split("?")[0]
          .replaceAll("\\", "/")
          .endsWith("/@google/model-viewer/lib/three-components/ARRenderer.js")
      )
        return { code: injectCameraPass(code), map: null };
    },
  };
}
