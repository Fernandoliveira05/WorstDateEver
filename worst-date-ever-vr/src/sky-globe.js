// Lightweight spherical sky dome shared by the park and the opening.
//
// One BackSide sphere, one ShaderMaterial, no textures: the gradient, sun and
// painted clouds are evaluated from the view direction in the fragment shader.
// The park uses a fixed dusk palette; the city/opening reuses the exact same
// material and shader with a 16x8 sphere that follows the camera (so the same
// pixels at 170 m or 420 m far plane, for ~224 triangles in one draw call).

export const PARK_SKY = Object.freeze({
  zenith: '#9a86b8',
  horizon: '#f0cfbd',
  ground: '#7e9559',
  sun: '#ffe0b0',
  cloud: '#efcfca',
  star: '#fff5e6'
});

/** Same shader/uniforms the park uses for its sky globe. */
export function createSkyMaterial(THREE, day, { sunDirection = [-.54, .57, .34] } = {}) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(day.zenith) },
      horizon: { value: new THREE.Color(day.horizon) },
      cloud: { value: new THREE.Color(day.cloud) },
      sun: { value: new THREE.Color(day.sun) },
      sunDirection: { value: new THREE.Vector3(...sunDirection).normalize() }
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
  });
}

/**
 * @param {typeof import('three')} THREE
 * @param {{zenith:string,horizon:string,cloud:string,sun:string}} day
 * @param {object} [options]
 * @param {boolean} [options.follow] keep the globe centred on the rendering camera
 * @param {number} [options.followScale] radius as a fraction of the far plane
 */
export function createSkyGlobe(THREE, day, {
  radius = 76, widthSegments = 32, heightSegments = 16,
  sunDirection, follow = false, followScale = .9
} = {}) {
  const geometry = new THREE.SphereGeometry(radius, widthSegments, heightSegments);
  const material = createSkyMaterial(THREE, day, { sunDirection });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -10;
  if (follow) {
    geometry.computeBoundingSphere();
    const sphere = geometry.boundingSphere;
    const matrix = new THREE.Matrix4();
    mesh.frustumCulled = false;
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      const scale = camera.far * followScale / (sphere.radius || 1);
      const e = camera.matrixWorld.elements;
      matrix.makeScale(scale, scale, scale).setPosition(
        e[12] - sphere.center.x * scale,
        e[13] - sphere.center.y * scale,
        e[14] - sphere.center.z * scale
      );
      mesh.matrixWorld.copy(matrix);
    };
  }
  return mesh;
}
