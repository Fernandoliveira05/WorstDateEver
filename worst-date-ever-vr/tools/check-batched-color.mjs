// Quick check: does THREE.BatchedMesh render per-vertex color in r184?
import * as THREE from 'three';

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(64, 64);
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
camera.position.z = 5;

const geometry = new THREE.PlaneGeometry(2, 2);
const colors = new Float32Array(geometry.attributes.position.count * 3);
for (let i = 0; i < colors.length; i += 3) { colors[i] = 1; colors[i + 1] = 0; colors[i + 2] = 0; }
geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

const material = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0 });
const batch = new THREE.BatchedMesh(10, geometry.attributes.position.count, geometry.index.count, material);
const geoId = batch.addGeometry(geometry);
batch.addInstance(geoId);
batch.layers.enable(0);
scene.add(batch);

const light = new THREE.DirectionalLight(0xffffff, 3);
light.position.set(0, 0, 5);
scene.add(light);

renderer.render(scene, camera);
const pixels = new Uint8Array(64 * 64 * 4);
renderer.getContext().readPixels(0, 0, 64, 64, renderer.getContext().RGBA, renderer.getContext().UNSIGNED_BYTE, pixels);
console.log('center pixel (should be red-ish):', [...pixels.slice((32 * 64 + 32) * 4, (32 * 64 + 32) * 4 + 4)]);
renderer.dispose();
