// Small wrist badge that advertises the Quest-style palm-up pinch menu
// gesture. It is only shown while the left palm faces the player.
export function createPalmMenuAffordance(THREE) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 160;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, 160, 160);
  context.beginPath();
  context.arc(80, 80, 70, 0, Math.PI * 2);
  context.fillStyle = '#35192ee6';
  context.fill();
  context.lineWidth = 8;
  context.strokeStyle = '#ffb1d1';
  context.stroke();
  // Two fingertips pinching toward the centre.
  context.strokeStyle = '#fff4fa';
  context.lineWidth = 14;
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(45, 58);
  context.lineTo(68, 75);
  context.moveTo(115, 102);
  context.lineTo(92, 85);
  context.stroke();
  context.fillStyle = '#ffb1d1';
  for (const [x, y] of [[74, 79], [86, 81]]) {
    context.beginPath();
    context.arc(x, y, 8, 0, Math.PI * 2);
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false
  }));
  sprite.name = 'Palm menu gesture affordance';
  sprite.renderOrder = 130;
  sprite.scale.setScalar(.058);
  sprite.visible = false;
  return sprite;
}
