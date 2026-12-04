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
