import fs from 'node:fs';
import { interactableProfile, INTERACTABLE_IDS } from '../../src/interaction/profiles.mjs';
const layouts = Object.fromEntries(['cantina', 'sushi', 'boteco', 'park'].map(n =>
  [n, JSON.parse(fs.readFileSync(new URL(`../../content/shared/${n}-layout.json`, import.meta.url)))]));
for (const id of INTERACTABLE_IDS) {
  const m = interactableProfile(id).modules.LiquidContainer;
  if (!m?.interior?.length) continue;
  const where = Object.entries(layouts).filter(([, l]) => l.props.some(p => (p.profileId ?? p.id) === id || p.id === id)).map(([n]) => n);
  console.log(id.padEnd(34), where.join(',').padEnd(10), m.liquid, 'shell', m.shellOpacity, JSON.stringify(m.shellMaterials), 'hide', JSON.stringify(m.openingCover ?? null), 'centre', JSON.stringify(m.center));
}
