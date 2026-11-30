export const venueBrands = {
  sushi: { name: 'Koi Torto', subtitle: 'SUSHI & SAQUÊ', base: '#17272b', ink: '#fff0ce', accent: '#ed714e', rim: 0x9f3c31, font: '800 102px "WDE DM Sans", sans-serif' },
  bistro: { name: 'A Mesa é Nossa', subtitle: 'BISTRÔ', base: '#254a3d', ink: '#fff0d4', accent: '#ecb877', rim: 0x9a643e, font: 'bold 76px Georgia' },
  bar: { name: 'Último Pedido', subtitle: 'BARZINHO', base: '#2f2034', ink: '#ffefc6', accent: '#fd8f64', rim: 0x813d5a, font: '900 84px "WDE DM Sans", sans-serif' }
};

function shape(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  ctx.fill();
}

export function drawVenueMark(ctx, id, x, y, size, brand = venueBrands[id]) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 120, size / 120);
  ctx.fillStyle = brand.accent;
  ctx.strokeStyle = brand.accent;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (id === 'sushi') {
    ctx.beginPath();
    ctx.rotate(-.36);
    ctx.ellipse(-4, 0, 35, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    shape(ctx, [[-28, 0], [-58, -22], [-50, 0], [-58, 18]]);
    ctx.fillStyle = brand.base;
    ctx.beginPath(); ctx.arc(12, -6, 4.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = brand.ink;
    ctx.beginPath(); ctx.moveTo(38, 22); ctx.quadraticCurveTo(18, 32, -12, 37); ctx.stroke();
  } else if (id === 'bistro') {
    ctx.beginPath(); ctx.ellipse(0, 0, 43, 43, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-29, 15); ctx.quadraticCurveTo(-21, -17, 0, -17);
    ctx.quadraticCurveTo(21, -17, 29, 15); ctx.closePath(); ctx.fill();
    ctx.fillRect(-32, 23, 64, 4);
    ctx.beginPath(); ctx.arc(0, -22, 4.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = brand.ink;
    ctx.beginPath(); ctx.ellipse(-11, -.5, 5, 2.5, -1, 0, Math.PI * 2); ctx.fill();
  } else {
    shape(ctx, [[-28, -28], [28, -28], [20, 32], [-20, 32]]);
    ctx.fillStyle = brand.base;
    ctx.fillRect(-17, -9, 34, 4); ctx.fillRect(-15, 1, 30, 4); ctx.fillRect(-13, 11, 26, 4);
    ctx.strokeStyle = brand.ink;
    ctx.beginPath(); ctx.moveTo(-14, -28); ctx.quadraticCurveTo(0, -51, 14, -28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(33, -23); ctx.lineTo(46, -32); ctx.moveTo(36, -11); ctx.lineTo(49, -12); ctx.stroke();
  }
  ctx.restore();
}

export function makeVenueSign(THREE, id, parent, box, mat) {
  const brand = venueBrands[id];
  const sign = new THREE.Group();
  sign.name = brand.name + ' restaurant sign';
  sign.position.set(id === 'bar' ? -.72 : -.24, id === 'bistro' ? 2.24 : 2.52, id === 'sushi' ? -7.50 : -7.51);
  const width = id === 'bistro' ? 2.82 : 2.55;
  const height = .84;
  // The solid backing sits in front of the wall and the printed face ahead of its bevel.
  box([width, height, .11], [0, 0, 0], mat(brand.rim, .54), sign);
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 336;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = brand.base;
  ctx.fillRect(0, 0, 1024, 336);
  ctx.strokeStyle = brand.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 15, 996, 306);
  if (id === 'bistro') {
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 26, 976, 284);
  }
  drawVenueMark(ctx, id, 171, 164, 233);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = brand.font;
  ctx.fillStyle = brand.ink;
  ctx.fillText(brand.name, 627, 145, 657);
  ctx.fillStyle = brand.accent;
  ctx.font = '700 31px "WDE DM Sans", sans-serif';
  ctx.letterSpacing = '8px';
  ctx.fillText(brand.subtitle, 627, 236);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(width - .050, height - .050),
    new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  face.position.z = .058;
  sign.add(face);
  parent.add(sign);
}

const printCollections = {
  bistro: [
    ['VINHOS', '#793b4d', '#f3cb9b'],
    ['DA HORTA', '#31564a', '#f0c786'],
    ['SOBREMESAS', '#aa6956', '#fff0cf']
  ],
  sushi: [
    ['SAQUÊ', '#303a50', '#ffdfae'],
    ['DO CHEF', '#813929', '#fff0c9'],
    ['KOI TORTO', '#254247', '#fc986f']
  ],
  bar: [
    ['CHOPE', '#673547', '#ffe3a1'],
    ['PETISCOS', '#6c492c', '#e8ce7c'],
    ['ÚLTIMO PEDIDO', '#35324a', '#f4967f']
  ]
};

export function drawVenuePrint(ctx, id, index) {
  const position = index % 3;
  const [title, ground, accent] = printCollections[id][position];
  const { width, height } = ctx.canvas;
  const x = width / 2;
  const y = height * .42;
  const radius = Math.min(width, height) * .245;
  ctx.fillStyle = ground; ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = accent; ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, width - 24, height - 24);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(radius / 56, radius / 56);
  ctx.fillStyle = accent; ctx.strokeStyle = accent; ctx.lineWidth = 5;
  if (position === 0) {
    if (id === 'bistro') {
      ctx.beginPath(); ctx.moveTo(-29, -39); ctx.lineTo(29, -39);
      ctx.bezierCurveTo(35, -14, 21, 17, 0, 17);
      ctx.bezierCurveTo(-21, 17, -35, -14, -29, -39); ctx.fill();
      ctx.fillRect(-3, 8, 6, 42); ctx.fillRect(-22, 47, 44, 6);
      ctx.fillStyle = ground; ctx.fillRect(-25, -34, 50, 11);
    } else {
      const handle = id === 'bar';
      ctx.beginPath(); ctx.roundRect(-38, -37, 62, 84, 9); ctx.fill();
      if (handle) { ctx.beginPath(); ctx.roundRect(18, -20, 30, 46, 8); ctx.stroke(); }
      ctx.fillStyle = ground;
      ctx.fillRect(-25, -14, 35, 5);
      ctx.fillRect(-25, -2, 35, 5);
      ctx.fillRect(-25, 10, 35, 5);
    }
  } else if (position === 1 && id === 'bistro') {
    for (const [a, b, tilt] of [[-19, -20, -.5], [22, -8, .7], [-20, 20, -.8], [12, 31, .5]]) {
      ctx.beginPath(); ctx.ellipse(a, b, 12, 24, tilt, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath(); ctx.moveTo(-13, 45); ctx.quadraticCurveTo(6, 15, 10, -42); ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.ellipse(0, 19, 48, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (position === 1 && id === 'sushi') {
      for (const x of [-28, 1, 28]) { ctx.beginPath(); ctx.roundRect(x - 11, -21, 22, 26, 5); ctx.fill(); }
    } else {
      shape(ctx, [[-33, 12], [37, 12], [23, -28], [-17, -35]]);
      ctx.fillStyle = ground; ctx.fillRect(-30, -2, 62, 5);
    }
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.fillStyle = accent;
  ctx.font = '700 ' + Math.min(56, width * .114) + 'px Georgia';
  ctx.fillText(title, x, height * .83, width * .83);
}
