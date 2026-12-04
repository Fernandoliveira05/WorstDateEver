import { fitSourced } from './sourced.js';

export function placeRoomModel(THREE, models, id, parent, size, position, yaw = 0, castShadow = false) {
  const model = fitSourced(THREE, models[id], size, position, [0, yaw, 0]);
  if (!model) return null;
  if (!castShadow) model.traverse(node => { if (node.isMesh) node.castShadow = false; });
  parent.add(model);
  return model;
}
