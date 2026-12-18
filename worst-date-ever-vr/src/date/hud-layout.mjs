// Layout math for the date HUD. Kept free of DOM/Three imports so the same
// rules can be unit-tested in Node against the real camera frustums.

export const DATE_HUD = Object.freeze({
  depth: 1.55,
  // Fraction of the full viewport kept clear on each edge (24 px at 1280x720).
  edgeInsetX: 24 / 1280,
  edgeInsetY: 24 / 720,
  timerScale: 1.5,
  timerCanvasWidth: 440,
  timerCanvasHeight: 152,
  timerPixelRatio: 2,
  // Comfortable HUD window at 1.55 m: ~33 deg azimuth / ~31.5 deg elevation,
  // well inside the 90-100 degree VR frustum and the 50-degree IWER eye view.
  vrSafeHalfWidth: 1.0,
  vrSafeHalfHeight: .95,
  vrVerticalFov: 90,
  vrHorizontalFov: 100,
  // Caption rig bottom alignment: its worst-case child bottom is -0.504 m.
  captionLift: .524,
  hintHeight: .153,
  hintGap: .045,
  barsScale: 1.3,
  barsGap: .035,
  objectivesScale: 1.3,
  objectivesDepth: 1.25,
  toastYFraction: .41 / .95,
  menuRowYFractions: [.10 / .95, .27 / .95],
  menuGap: .04,
  // Peripheral HUD layout: every element stays outside the central cone
  // (|azimuth| <= 22 deg, elevation -15..+18 deg) while playing. Objectives
  // are the on-demand exception and open centred in front.
  centralCone: Object.freeze({
    halfAzimuthDeg: 22,
    bottomElevationDeg: -15,
    topElevationDeg: 18
  }),
  peripheral: Object.freeze({
    timer: Object.freeze({ az: 0, el: 24 }),
    bars: Object.freeze({ az: 34, el: 24 }),
    hint: Object.freeze({ az: -30, el: 33, scale: .85, opacity: .8 }),
    captionEl: -27,
    cards: Object.freeze({ az: 34, rowEls: Object.freeze([-6, -17]) }),
    toastEl: 22.5,
    requirementEl: 28.5,
    notebook: Object.freeze({ az: -33, el: -26 }),
    relationshipToast: Object.freeze({ az: 34, el: 13 })
  }),
  // Feeling bars float above the head; their top edge never rises past this
  // elevation from the eye. 22 deg is well inside a 90-degree VR FOV and keeps
  // the bars off the top edge even with the seated desktop camera's ~10 deg
  // downward pitch, while staying above the hair and clear of the face.
  barsMaxTopElevationDeg: 22,
  objectiveCanvasWidth: 1040,
  objectiveCanvasHeight: 440,
  objectivePixelRatio: 2,
  headerLeft: 62,
  headerRight: 1005,
  headerGap: 20
});

export const END_SCREEN_PALETTE = Object.freeze({
  panel: '#2b1630',
  backdrop: '#211628',
  eyebrow: '#f9a8d4',
  titleBad: '#ff9ec9',
  titleGood: '#8ef0c8',
  rule: '#e06aa8',
  body: '#fff4e8',
  cue: '#f2c4d5'
});

// Side helper cards (Interagir / Centralizar) are gaze-triggered controls used
// on desktop and in VR. They sit below eye level and slightly smaller so they
// no longer cover background NPCs framed beside the date's head.
export const SIDE_MENU_STYLE = Object.freeze({
  y: -.12,
  rowGap: .20,
  scale: .85
});

const DEG = Math.PI / 180;

/** Camera-space half extents used by the head-locked HUD at `DATE_HUD.depth`. */
export function hudViewBounds({ fovDeg = 80, aspect = 16 / 9, isVr = false } = {}) {
  const depth = DATE_HUD.depth;
  if (isVr) return {
    halfWidth: DATE_HUD.vrSafeHalfWidth, halfHeight: DATE_HUD.vrSafeHalfHeight, depth, isVr: true
  };
  const halfHeight = depth * Math.tan(fovDeg * DEG / 2);
  return { halfWidth: halfHeight * aspect, halfHeight, depth, isVr: false };
}

// Use the lower of the two eye ceilings and keep the timer in the VR comfort window.
export function timerPlacement(camera, xr, isVr, height) {
  const bounds = hudViewBounds({ fovDeg: camera?.fov, isVr });
  const eyes = isVr && xr?.getCamera()?.cameras;
  let top = isVr ? bounds.halfHeight : Infinity;
  for (const view of eyes?.length ? eyes : [camera]) {
    const matrix = view?.projectionMatrix?.elements;
    if (matrix?.[5] > 0)
      top = Math.min(top, bounds.depth * (1 + matrix[9]) / matrix[5]);
  }
  if (!Number.isFinite(top)) top = bounds.halfHeight;
  const inset = isVr ? .08 : DATE_HUD.edgeInsetY;
  return { x: 0, y: top * (1 - 2 * inset) - height / 2, z: -bounds.depth };
}

/**
 * Place a corner-anchored HUD plane inside the view bounds with a fixed
 * viewport-fraction inset (24 px at 720p) on both axes.
 */
export function placeHudCorner(bounds, size, corner = 'top-left', inset = {
  x: DATE_HUD.edgeInsetX, y: DATE_HUD.edgeInsetY
}) {
  const signX = corner.includes('left') ? -1 : 1;
  const signY = corner.includes('top') ? 1 : -1;
  const insetX = inset.x * 2 * bounds.halfWidth;
  const insetY = inset.y * 2 * bounds.halfHeight;
  return {
    x: signX * (bounds.halfWidth - insetX - size.width / 2),
    y: signY * (bounds.halfHeight - insetY - size.height / 2),
    z: -bounds.depth,
    width: size.width,
    height: size.height
  };
}

/**
 * Camera-space centre for a HUD element whose centre ray sits at `az`/`el`
 * degrees from forward gaze, at a constant z depth. Keeps the exact angular
 * centre independent of the panel's offset along x.
 */
export function peripheralPlacement({ az = 0, el = 0, depth = DATE_HUD.depth } = {}) {
  const azRad = az * DEG;
  const elRad = el * DEG;
  return {
    x: depth * Math.tan(azRad),
    y: depth * Math.tan(elRad) / Math.cos(azRad),
    z: -depth
  };
}

/** Project a camera-space HUD plane to NDC bounds for a perspective camera. */
export function projectHudRect(placement, { fovDeg = 80, aspect = 16 / 9 } = {}) {
  const depth = -placement.z;
  const halfHeight = depth * Math.tan(fovDeg * DEG / 2);
  const halfWidth = halfHeight * aspect;
  return {
    left: (placement.x - placement.width / 2) / halfWidth,
    right: (placement.x + placement.width / 2) / halfWidth,
    bottom: (placement.y - placement.height / 2) / halfHeight,
    top: (placement.y + placement.height / 2) / halfHeight
  };
}

/** Angular extents (degrees) of a camera-space HUD plane seen from the eye. */
export function hudAngles(placement) {
  const depth = -placement.z;
  return {
    topElevationDeg: Math.atan((placement.y + placement.height / 2) / depth) / DEG,
    bottomElevationDeg: Math.atan((placement.y - placement.height / 2) / depth) / DEG,
    leftAzimuthDeg: Math.atan((placement.x - placement.width / 2) / depth) / DEG,
    rightAzimuthDeg: Math.atan((placement.x + placement.width / 2) / depth) / DEG
  };
}

/**
 * Header row boxes for the objectives panel. Stage is pinned right, meta is
 * right-aligned just before it with `gap`, and title sits at `left`; widths
 * come from canvas measureText so no count/stage label can overlap.
 */
export function objectiveHeaderLayout({
  titleWidth, metaWidth, stageWidth,
  left = DATE_HUD.headerLeft, right = DATE_HUD.headerRight, gap = DATE_HUD.headerGap
}) {
  const stage = { left: right - stageWidth, right };
  const meta = { left: stage.left - gap - metaWidth, right: stage.left - gap };
  const title = { left, right: left + titleWidth };
  return { title, meta, stage, fits: title.right + gap <= meta.left };
}

/** Lower a floating panel just enough that its top edge stays below maxElevationDeg. */
export function clampPanelTopToElevation({ anchor, halfHeight, eye, maxElevationDeg = DATE_HUD.barsMaxTopElevationDeg }) {
  const horizontal = Math.hypot(anchor.x - eye.x, anchor.z - eye.z);
  const maxTop = eye.y + Math.max(horizontal, 1e-3) * Math.tan(maxElevationDeg * DEG);
  const top = anchor.y + halfHeight;
  if (top <= maxTop) return { y: anchor.y, clamped: false };
  return { y: anchor.y - (top - maxTop), clamped: true };
}

export function relativeLuminance(hex) {
  const value = String(hex).replace('#', '');
  const channels = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255)
    .map(channel => channel <= .03928 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
}

export function contrastRatio(colorA, colorB) {
  const [lighter, darker] = [relativeLuminance(colorA), relativeLuminance(colorB)]
    .sort((a, b) => b - a);
  return (lighter + .05) / (darker + .05);
}
