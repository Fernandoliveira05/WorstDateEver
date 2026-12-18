// Title + creator credits for the opening cinematic, as world-space planes.
//
//   const credits = installOpeningCredits({ THREE, parent, bird, plan, config, camera, boxes });
//   credits.tick({ frame: bird.frame, camera: threeCamera });   // every frame
//   credits.hide();                                            // flight over / skip
//   credits.dispose();
//
// The title is the real brand-art logo canvas (src/brand-art.js, the same one
// the game menu uses) on a large plane ON the bird path: the bird and the
// camera fly through its centre. Creator and teacher names follow, alternating
// right and left of the path, each facing the oncoming camera. Everything lives
// in the 3D scene (no DOM overlay), so it renders in immersive VR too.
//
// Placement (arc fraction → world position + lateral offset + collision nudge)
// is pure and lives in opening-credits-plan.mjs. This module only owns the
// canvases, textures, meshes and the per-frame opacity fade (no allocations).

import { loadBrandArt } from '../brand-art.js';
import { planOpeningCredits, creditOpacity } from './opening-credits-plan.mjs';

const BRAND_URL = `${import.meta.env?.BASE_URL ?? '/'}assets/bedroom/BrandBoard.png`;
const FONT_URL = `${import.meta.env?.BASE_URL ?? '/'}assets/fonts/DMSans-Variable.ttf`;

// Loaded once per page; the font is shared by every install (and the fallback
// stack keeps the credits readable if it ever fails).
let fontPromise = null;
function ensureFont(family) {
  if (fontPromise) return fontPromise;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false);
  const url = new URL(FONT_URL, document.baseURI).href;
  fontPromise = new FontFace('WDE DM Sans', `url(${url})`, { weight: '100 1000', style: 'normal' }).load()
    .then(face => { document.fonts.add(face); return true; })
    .catch(error => { console.warn('[credits] DM Sans unavailable, using system-ui', error?.message ?? error); return false; });
  return fontPromise;
}

const noop = () => {};
const stub = () => ({ tick: noop, hide: noop, dispose: noop, ready: false, whenReady: Promise.resolve(false) });

/**
 * @param {object} o
 * @param {THREE} o.THREE
 * @param {THREE.Object3D} o.parent          scene root the planes are added to
 * @param {object} o.bird                    callable bird controller
 * @param {object} o.plan                    planOpeningFlight() result
 * @param {object} o.config                  OPENING_SHOTS.credits
 * @param {THREE.Camera} o.camera            render camera (also the XR eye on the rig)
 * @param {object[]} [o.boxes]               city-bounds footprints to avoid
 * @param {(m:string)=>void} [o.warn]
 */
export function installOpeningCredits(o) {
  const { THREE, parent, bird, plan, config, camera, boxes = [], warn = message => console.warn(message) } = o;
  const path = bird.sequence?.path;
  if (!config || !path || !parent || !camera) return stub();
  if (!boxes.length) warn('[credits] no city footprints provided; placing without collision checks');

  // --- scene graph -----------------------------------------------------------
  const group = new THREE.Group();
  group.name = 'Opening credits';
  group.visible = false;
  parent.add(group);

  const entries = [];              // { item, mesh, material, subtitleMesh, subtitleMaterial }
  const textures = [];
  const geometries = [];
  const materials = [];
  let ready = false, disposed = false;
  let resolveReady;
  const whenReady = new Promise(resolve => { resolveReady = resolve; });

  // Reused per frame (no allocations in tick).
  const up = new THREE.Vector3(0, 1, 0);
  const tmpCam = new THREE.Vector3();
  const tmpBird = new THREE.Vector3();
  const tmpDelta = new THREE.Vector3();
  const tmpTangent = new THREE.Vector3();
  const tmpCentre = new THREE.Vector3();
  const tmpNormal = new THREE.Vector3();
  const tmpX = new THREE.Vector3();
  const tmpBasis = new THREE.Matrix4();

  function canvasTexture(canvas) {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    textures.push(texture);
    return texture;
  }

  function makePlane(texture, item, order) {
    const geometry = new THREE.PlaneGeometry(item.width, item.height);
    const material = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, toneMapped: false, depthWrite: false,
      side: THREE.FrontSide
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.fromArray(item.position);
    // Plane +Z must face back along the route (toward the oncoming camera).
    tmpNormal.fromArray(item.normal);
    tmpX.crossVectors(up, tmpNormal).normalize();
    tmpBasis.makeBasis(tmpX, up, tmpNormal);
    mesh.quaternion.setFromRotationMatrix(tmpBasis);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    geometries.push(geometry);
    materials.push(material);
    group.add(mesh);
    return { mesh, material };
  }

  // --- canvases --------------------------------------------------------------
  function makeTitleCanvas(logo) {
    const scale = 4;     // ~5 m plane ⇒ ~300 px/m, sharp enough for VR close-ups
    const width = Math.round(logo.width * scale);
    const height = Math.round(logo.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    const pad = Math.round(height * .045);
    const innerW = width - pad * 2, innerH = height - pad * 2;
    // A soft plum shadow separates the cream logo from the bright sky.
    ctx.shadowColor = 'rgba(39, 24, 54, .7)';
    ctx.shadowBlur = height * .055;
    ctx.shadowOffsetY = height * .022;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logo, pad, pad, innerW, innerH);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    return canvas;
  }

  function nameMetrics(text) {
    const pixels = config.names.pixels ?? {};
    const fontPx = pixels.font ?? 190, lineH = pixels.height ?? 300, pad = pixels.pad ?? 70;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = `800 ${fontPx}px ${config.fontFamily}`;
    const textWidth = Math.ceil(ctx.measureText(text).width);
    canvas.width = Math.max(lineH, textWidth + pad * 2);
    canvas.height = lineH;
    return { canvas, ctx, fontPx, lineH, pad };
  }

  function drawSubtitle(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    const fontPx = 96;
    ctx.font = `700 ${fontPx}px ${config.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 12;
    ctx.strokeStyle = config.palette.plum;
    ctx.strokeText(text, canvas.width / 2, canvas.height * .54);
    ctx.fillStyle = config.palette.rose;
    ctx.fillText(text, canvas.width / 2, canvas.height * .54);
    return { canvas, texture: canvasTexture(canvas) };
  }

  function planeSizeFor(canvas) {
    const nominal = config.names.height ?? 1;
    let width = nominal * canvas.width / canvas.height;
    let height = nominal;
    const max = config.names.maxWidth ?? 3.4;
    if (width > max) { const k = max / width; width = max; height *= k; }
    return { width, height };
  }

  // --- build (async: font + brand art) --------------------------------------
  function build(fontLoaded, artwork) {
    if (disposed) return;
    const titleCanvas = makeTitleCanvas(artwork.logo);
    const titleSize = { width: config.title.width, height: config.title.width * titleCanvas.height / titleCanvas.width };

    const nameCanvases = [], sizes = [];
    for (const text of config.names.order) {
      const { canvas } = nameMetrics(text);
      const size = planeSizeFor(canvas);
      nameCanvases.push({ text, canvas, size });
      sizes.push(size);
    }

    const arcAt = time => bird.sequence.evaluate(time).distance ?? 0;
    const placed = planOpeningCredits({
      config, boundaries: plan.boundaries, path, arcAt, boxes, sizes, titleSize, warn
    });

    // Title (the real brand logo, on the path).
    if (placed.title) {
      const entry = makePlane(canvasTexture(titleCanvas), placed.title, 200);
      entries.push({ item: placed.title, ...entry });
    }

    // Names, in order, with a subtitle above any name that has one.
    placed.names.forEach((item, index) => {
      const { canvas } = nameCanvases[index];
      const { texture } = drawNameInto(canvas, item.text);
      const entry = makePlane(texture, item, 201);
      const record = { item, ...entry };
      if (item.subtitle) {
        const sub = drawSubtitle(item.subtitle);
        const size = { width: 1.55, height: 1.55 * sub.canvas.height / sub.canvas.width };
        const subtitleItem = {
          ...item,
          position: [item.position[0], item.position[1] + item.height / 2 + size.height / 2 + .08, item.position[2]],
          width: size.width, height: size.height
        };
        record.subtitle = makePlane(sub.texture, subtitleItem, 202);
      }
      entries.push(record);
    });

    ready = true;
    resolveReady?.(true);
  }

  // Draw directly into a pre-measured canvas (avoids measuring twice).
  function drawNameInto(canvas, text) {
    const ctx = canvas.getContext('2d');
    const pixels = config.names.pixels ?? {};
    const fontPx = pixels.font ?? 190, lineH = pixels.height ?? 300;
    const { cream, plum } = config.palette;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `800 ${fontPx}px ${config.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = plum;
    ctx.lineWidth = Math.max(8, fontPx * .075);
    ctx.shadowColor = 'rgba(39, 24, 54, .55)';
    ctx.shadowBlur = fontPx * .18;
    ctx.shadowOffsetY = fontPx * .055;
    const x = canvas.width / 2, y = lineH * .53;
    ctx.strokeText(text, x, y);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = cream;
    ctx.fillText(text, x, y);
    return { canvas, texture: canvasTexture(canvas) };
  }

  Promise.all([ensureFont(config.fontFamily), loadBrandArt(BRAND_URL)])
    .then(([fontLoaded, artwork]) => build(fontLoaded, artwork))
    .catch(error => {
      console.warn('[credits] could not build title/credits', error?.message ?? error);
      resolveReady?.(false);
    });

  // --- per-frame fade --------------------------------------------------------
  function hide() {
    group.visible = false;
    for (const entry of entries) {
      entry.mesh.visible = false;
      if (entry.subtitle) entry.subtitle.mesh.visible = false;
    }
  }

  function tick({ frame, camera: view }) {
    if (!ready || !frame) { hide(); return; }
    const cam = (view ?? camera).getWorldPosition(tmpCam);
    tmpBird.fromArray(frame.position);
    const arc = frame.distance ?? 0;
    // Horizontal flight heading (no path.tangentAt(); that allocates per call).
    const yaw = frame.rotation?.yaw ?? 0;
    tmpTangent.set(Math.sin(yaw), 0, Math.cos(yaw));
    // Camera arc ≈ bird arc + how far the camera is ahead along the tangent.
    const camArc = arc + tmpDelta.copy(cam).sub(tmpBird).dot(tmpTangent);

    let any = false;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const dAlong = entry.item.arc - camArc;
      tmpCentre.fromArray(entry.item.position);
      const distance = cam.distanceTo(tmpCentre);
      const opacity = creditOpacity(dAlong, distance, entry.item.fade);
      const show = opacity > .002;
      entry.mesh.visible = show;
      entry.material.opacity = opacity;
      if (entry.subtitle) {
        entry.subtitle.mesh.visible = show;
        entry.subtitle.material.opacity = opacity;
      }
      if (show) any = true;
    }
    group.visible = any;
  }

  function dispose() {
    disposed = true;
    ready = false;
    hide();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    group.removeFromParent();
    entries.length = 0;
  }

  return {
    tick, hide, dispose, group, whenReady,
    get ready() { return ready; },
    /** QA/inspection helpers (not used by the per-frame path). */
    get placements() { return entries.map(entry => entry.item); },
    get visibility() {
      return entries.map(entry => ({
        text: entry.item.text,
        visible: entry.mesh.visible,
        opacity: +entry.material.opacity.toFixed(3)
      }));
    }
  };
}
