// World-space cues for the optional candy errand. The phone asks the player to
// leave it behind and walk to the corridor machine, so the bedroom door handle
// glows, a small label points the way, and the vending machine backlight warms
// up. Everything here is built once and only costs a little math while the hub
// asks for a candy; nothing is allocated per frame.
const AMBER = 0xffb15a;
const LABEL = 'Doces → corredor';
const LABEL_HEIGHT = 0.56;
const LABEL_INWARD = 0.22;

function labelTexture(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(39, 24, 54, .86)';
  ctx.beginPath();
  ctx.roundRect(5, 5, 502, 118, 28);
  ctx.fill();
  ctx.strokeStyle = '#ffd08c';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#fff3d8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 46px system-ui, sans-serif';
  ctx.fillText(LABEL, 256, 65, 460);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createCandyHints(THREE, parent, { handle, shop, roomPoint } = {}) {
  const group = new THREE.Group();
  group.name = 'Dica do doce no corredor';
  group.visible = false;
  parent.add(group);

  const labelMaterial = new THREE.SpriteMaterial({
    map: labelTexture(THREE), transparent: true, opacity: 1, depthWrite: false, toneMapped: false
  });
  const label = new THREE.Sprite(labelMaterial);
  label.scale.set(.54, .135, 1);
  const labelBase = new THREE.Vector3();
  if (handle) {
    handle.updateWorldMatrix(true, false);
    const at = handle.getWorldPosition(new THREE.Vector3());
    // In front of the door on the bedroom side (toward the room point), so it
    // reads from inside whichever wall the entrance door sits on.
    const inward = roomPoint
      ? new THREE.Vector3(roomPoint[0] - at.x, 0, roomPoint[2] - at.z)
      : new THREE.Vector3(0, 0, 1);
    if (inward.lengthSq() > 1e-6) inward.normalize(); else inward.set(0, 0, 1);
    at.addScaledVector(inward, LABEL_INWARD);
    at.y += LABEL_HEIGHT;
    parent.updateWorldMatrix(true, false);
    parent.worldToLocal(at);
    labelBase.copy(at);
  }
  label.position.copy(labelBase);
  group.add(label);

  // The handle shares its GLTF materials with the rest of the door, so clone
  // per mesh before touching emissive values.
  const glows = [];
  handle?.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material) return;
    const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(material => {
      if (!material?.emissive) return material;
      const clone = material.clone();
      glows.push({ material: clone, base: clone.emissive.clone(), intensity: clone.emissiveIntensity ?? 0 });
      return clone;
    });
    mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
  });

  const amber = new THREE.Color(AMBER);
  let active = false;

  function reset() {
    label.position.copy(labelBase);
    labelMaterial.opacity = 1;
    for (const glow of glows) {
      glow.material.emissive.copy(glow.base);
      glow.material.emissiveIntensity = glow.intensity;
    }
  }

  function setActive(value) {
    const next = Boolean(value && handle);
    if (next === active) return;
    active = next;
    group.visible = next;
    shop?.setHint(next);
    if (!next) reset();
  }

  function update(elapsed) {
    if (!active) return;
    const pulse = .5 + .5 * Math.sin(elapsed * 2.2);
    labelMaterial.opacity = .60 + .32 * pulse;
    label.position.y = labelBase.y + .012 * Math.sin(elapsed * 1.7);
    for (const glow of glows) {
      glow.material.emissive.copy(glow.base).lerp(amber, .25 + .45 * pulse);
      glow.material.emissiveIntensity = glow.intensity + .20 + .42 * pulse;
    }
  }

  return { group, setActive, update };
}
