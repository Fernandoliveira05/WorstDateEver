export function buildParkSky(THREE, parent, day, { meadow = true, skyline = true } = {}) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(76, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(day.zenith) },
      horizon: { value: new THREE.Color(day.horizon) },
      cloud: { value: new THREE.Color(day.cloud) },
      sun: { value: new THREE.Color(day.sun) },
      sunDirection: { value: new THREE.Vector3(-.54, .57, .34).normalize() }
    },
    vertexShader: `
      varying vec3 vPosition;
      void main() {
        vPosition = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 vPosition;
      uniform vec3 zenith, horizon, cloud, sun, sunDirection;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.545);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        vec3 d = normalize(vPosition);
        float light = max(0., dot(d, sunDirection));
        vec3 sky = mix(horizon, zenith, smoothstep(-.06, .78, d.y));
        sky = mix(sky, sun, pow(light, 6.) * .20);
        if (d.y > .065) {
          vec2 p = d.xz * vec2(2.9, 4.8) / max(d.y, .14) + vec2(9.2, 1.2);
          float cover = noise(p) * .65 + noise(p * 2.04 + 17.) * .24 + noise(p * 4.08) * .11;
          float edge = smoothstep(.49, .65, cover) * smoothstep(.065, .21, d.y);
          vec3 shade = mix(vec3(.64, .76, .84), cloud, smoothstep(.49, .73, cover));
          sky = mix(sky, shade, edge * .93);
        }
        sky = mix(sky, sun, smoothstep(.9985, .99935, light) * .93);
        gl_FragColor = vec4(sky, 1.);
        #include <colorspace_fragment>
      }
    `
  }));
  sky.name = 'Park sky';
  sky.renderOrder = -10;
  parent.add(sky);

  if (meadow) {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(51, 64),
      new THREE.MeshBasicMaterial({ color: day.ground }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -.022;
    parent.add(ground);
  }

  if (!skyline) return;
  // An instanced perimeter gives every direction a layered skyline at low draw cost.
  const dummy = new THREE.Object3D();
  for (const [layer, count, color] of [[0, 48, 0x91bfaa], [1, 38, 0x739c77], [2, 31, 0x5c895b]]) {
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color }), count);
    for (let i = 0; i < count; i++) {
      const angle = (i + layer * .47) * 2 * Math.PI / count;
      const radius = 42 - layer * 7 + 1.5 * Math.sin(i * 3.12);
      const height = 1.7 + .95 * (1 + Math.sin(i * 2.441 + layer)) + (2 - layer) * .24;
      dummy.position.set(Math.cos(angle) * radius, height * .41, Math.sin(angle) * radius);
      dummy.rotation.set(0, -angle, .12 * Math.sin(i));
      dummy.scale.set(2.18 + .56 * Math.sin(i * 2.8), height, 2.8 + .62 * Math.cos(i * 4));
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
      crowns.setColorAt(i, new THREE.Color(1, 1, 1).multiplyScalar(.87 + .13 * Math.sin(i * 1.12) ** 2));
    }
    parent.add(crowns);
  }
}
