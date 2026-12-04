// Fixtures select runtime affordances in body-local space. Grip positions,
// finger poses and collision remain owned by the game.
const room = 'public/assets/bedroom/scene.glb.gz';
const props = 'src/bedroom-props.js';
const wardrobe = 'public/assets/bedroom/wardrobe_2door.glb';
const laptop = 'src/bedroom-laptop.js';

export const bedroomCases = {
  'bedroom-single-hand': { runtime: 'wde_78', zone: 'handle', source: room, singleHand: true },
  'bedroom-mug': { runtime: 'wde_78', zone: 'handle', source: room },
  'bedroom-liquid-cup': { runtime: 'wde_78', zone: 'side-6', source: room },
  'bedroom-plate-rim': { runtime: 'wde_106', zone: ['side-4', 'side-0'], source: room },
  'bedroom-plate-support': { runtime: 'wde_106', zone: 'bottom', source: room },
  'bedroom-basket': { runtime: 'laundry-basket', zone: ['rim-x--1', 'rim-x-1'], twoHands: true, source: props },
  'bedroom-laptop-lid': { runtime: 'laptop-lid', zone: 'front-edge', source: laptop },
  'bedroom-laptop-base': { runtime: 'Notebook dobrável', zone: ['left-edge', 'right-edge'], twoHands: true, source: laptop },
  'bedroom-bottle': { runtime: 'desk-water-bottle', zone: ['side-4', 'side-0'], source: props },
  'bedroom-book': { runtime: 'wde_131', zone: ['edge-1', 'edge-0'], source: room },
  'bedroom-hanger': { runtime: 'wardrobe-hanging-shirt-1', zone: 'hanger', source: 'src/bedroom-wardrobe.js' },
  'bedroom-folded-shirt': { runtime: 'wardrobe-shirt-1', zone: 'edge-3', source: 'src/bedroom-wardrobe.js' },
  'bedroom-shoe-box': { runtime: 'wardrobe-shoe-box', zone: ['edge-1', 'edge-0'], source: 'src/bedroom-wardrobe.js' },
  'bedroom-door-lever': { runtime: 'wde_36', zone: 'lever-front', source: room },
  'bedroom-wardrobe-handle': { runtime: 'wardrobe-door-left', zone: 'handle', source: wardrobe },
  'bedroom-drawer-handle': { runtime: 'wde_46', zone: 'handle', source: room },
  'bedroom-chair': { runtime: 'desk-chair', zone: ['back-left', 'back-right'], twoHands: true, source: 'src/bedroom-furniture.js' },
  'bedroom-phone': { runtime: 'wde_51', zone: ['left-rail', 'right-rail'], source: room }
};
