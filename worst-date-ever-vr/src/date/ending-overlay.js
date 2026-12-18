import { UI_LAYER } from '../ui-layout.mjs';

export const ENDING_HOLD = 1.4;
export const PHRASE_TIME = 5;

// Both finales share the camera overlay, hold-to-skip controls and timed return.
export function createEndingOverlay(THREE, { camera, duration, phrase, detail, isVr, onFinish,
  rejection = false, offsetX = 0 }) {
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({
    color: 0xffedea, transparent: true, opacity: .075, depthTest: false,
    depthWrite: false, toneMapped: false, fog: false
  }));
  veil.position.z = -.72;
  veil.renderOrder = UI_LAYER.screenFlash;
  veil.frustumCulled = false;
  const hud = makeEndingHud(THREE, rejection);
  hud.mesh.position.x = offsetX;
  hud.mesh.visible = false;
  const inputs = new Set();
  let elapsed = 0, held = 0, phraseElapsed = 0;
  let showingPhrase = false, finished = false;
  let hudKey = '';

  function hold(source, value) {
    if (showingPhrase) return;
    if (value) inputs.add(source);
    else {
      inputs.delete(source);
      if (!inputs.size) held = 0;
    }
  }

  function tick(dt) {
    if (finished) return null;
    if (!showingPhrase) {
      elapsed += dt;
      held = inputs.size ? held + dt : 0;
      if (held >= ENDING_HOLD || elapsed >= duration) {
        showingPhrase = true;
        hud.drawPhrase(phrase, detail);
        hud.mesh.visible = true;
        hud.mesh.position.set(0, -.015, -1.45);
      }
    }
    if (showingPhrase) {
      phraseElapsed += dt;
      veil.material.color.setHex(0xffedea);
      veil.material.opacity = Math.min(.94, .2 + phraseElapsed * 2.1);
      hud.mesh.material.opacity = Math.min(1, phraseElapsed * 3.5);
      const aspect = camera.children.find(child => child.isPerspectiveCamera)?.aspect ?? 1;
      hud.mesh.scale.setScalar(isVr() ? 1.5 : Math.min(rejection ? 2.2 : 1.5, aspect * 2.25));
      if (phraseElapsed >= PHRASE_TIME) {
        finished = true;
        onFinish();
      }
      return null;
    }

    // Keep the short shot clear until the player actually starts skipping it.
    hud.mesh.visible = !rejection || held > 0;
    const progress = Math.round(48 * Math.min(1, held / ENDING_HOLD));
    const vr = isVr();
    const nextKey = progress + '|' + vr;
    if (hud.mesh.visible && nextKey !== hudKey) {
      hudKey = nextKey;
      hud.drawHint(vr ? 'Segure o gatilho ou a pinça' : 'Segure Espaço', progress / 48);
    }
    return elapsed;
  }

  function dispose() {
    for (const mesh of [hud.mesh, veil]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    hud.texture.dispose();
  }

  return { activate: () => camera.add(veil, hud.mesh), tick, hold, veil, dispose };
}

function makeEndingHud(THREE, rejection) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1080, height: 390 });
  const paint = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.13, .408), new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false
  }));
  mesh.position.set(0, -.47, -1.45);
  mesh.renderOrder = UI_LAYER.modalText;
  paint.textAlign = 'center';
  paint.textBaseline = 'middle';

  function drawHint(instruction, progress) {
    paint.clearRect(0, 0, 1080, 390);
    paint.fillStyle = '#392034eb';
    paint.beginPath(); paint.roundRect(218, 249, 644, 105, 39); paint.fill();
    paint.fillStyle = '#fff5ee';
    paint.font = '600 33px system-ui';
    paint.fillText(instruction + ' para sair', 540, 287, 590);
    paint.fillStyle = '#845571';
    paint.fillRect(340, 321, 400, 5);
    paint.fillStyle = '#f6a4c1';
    paint.fillRect(340, 321, 400 * progress, 5);
    texture.needsUpdate = true;
  }

  function drawPhrase(phrase, detail) {
    paint.clearRect(0, 0, 1080, 390);
    paint.fillStyle = '#833052';
    paint.font = 'italic 700 57px Georgia, serif';
    paint.fillText(rejection ? 'Não rolou!' : 'Vocês deram certo!', 540, 86);
    paint.fillStyle = '#bf7c97';
    if (rejection) {
      paint.fillRect(405, 139, 103, 2);
      paint.fillRect(572, 139, 103, 2);
      // The wedding rule splits around a broken heart.
      paint.fillStyle = '#ba385e';
      paint.beginPath();
      paint.moveTo(537, 132);
      paint.bezierCurveTo(527, 117, 509, 136, 535, 154);
      paint.lineTo(531, 143); paint.lineTo(538, 141); paint.lineTo(533, 136);
      paint.moveTo(544, 129);
      paint.bezierCurveTo(557, 121, 568, 136, 541, 155);
      paint.lineTo(538, 146); paint.lineTo(546, 143); paint.lineTo(540, 136);
      paint.fill();
    } else paint.fillRect(430, 139, 220, 2);
    paint.fillStyle = '#452437';
    paint.font = '600 34px system-ui';
    const lines = [''];
    for (const word of phrase.split(/\s+/)) {
      const candidate = lines.at(-1) ? lines.at(-1) + ' ' + word : word;
      if (lines.at(-1) && paint.measureText(candidate).width > 840) lines.push(word);
      else lines[lines.length - 1] = candidate;
    }
    lines.forEach((line, index) => paint.fillText(line, 540, 185 + index * 47, 880));
    if (detail) {
      paint.fillStyle = '#833052';
      paint.font = '600 27px system-ui';
      paint.fillText(detail, 540, 346, 965);
    }
    texture.needsUpdate = true;
  }

  return { mesh, texture, drawHint, drawPhrase };
}
