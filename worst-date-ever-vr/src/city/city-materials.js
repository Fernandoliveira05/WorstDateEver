// One cheap material family for the whole city (buildings, streets, vehicles).
//
// The city is lit analytically in the shader: a hemisphere term plus one sun
// direction, and a distance haze toward the horizon colour. No scene lights are
// evaluated, so the city costs the same on the Quest whatever the bedroom's
// light rig does, and the bedroom lights never wash the facades outside.
// Vertex-colour alpha marks glow corners (lit windows, lamps, headlights):
// lit like paint by day, self-lit at night. All materials share one uniform
// block, so `setCityTime` restyles every city mesh at once.
//
// Two distance terms, both radial (distance from the eye, so nothing swims when
// the player turns their head in VR): the soft `haze` that tints the city, and
// the `fog` that takes everything to the sky's horizon colour before the edge
// of the map (src/city/city-horizon.js adds the hills and the outer ground that
// fade out under it).

import skyPalette from '../../content/shared/sky.json' with { type: 'json' };
import { PARK_SKY } from '../sky-globe.js';

export const CITY_TIMES = {
  // 0: golden afternoon (the game's opening light), 1: clear day, 2: night.
  0: { sun: [-.42, .38, .82], sunColor: '#ffd3a1', sunStrength: 1.05, sky: '#c9c2c4', ground: '#7a6450', ambient: .62,
       haze: '#e8c7a6', hazeNear: 45, hazeFar: 190, glow: .12,
       fog: skyPalette.golden.horizon, fogNear: 105, fogFar: 235 },
  1: { sun: [-.3, .8, .5], sunColor: '#fff3dc', sunStrength: .95, sky: '#d5e3ec', ground: '#86806a', ambient: .7,
       haze: '#c7d9e3', hazeNear: 60, hazeFar: 230, glow: 0,
       fog: skyPalette.day.horizon, fogNear: 115, fogFar: 245 },
  2: { sun: [.35, .6, -.5], sunColor: '#8ea2d6', sunStrength: .28, sky: '#36406b', ground: '#1b1a24', ambient: .42,
       haze: '#1c2240', hazeNear: 25, hazeFar: 150, glow: 1,
       fog: skyPalette.night.horizon, fogNear: 90, fogFar: 215 }
};

export function createCityMaterials(THREE) {
  const uniforms = {
    citySunDir: { value: new THREE.Vector3() },
    citySunColor: { value: new THREE.Color() },
    citySky: { value: new THREE.Color() },
    cityGround: { value: new THREE.Color() },
    cityHaze: { value: new THREE.Color() },
    cityHazeRange: { value: new THREE.Vector2() },
    cityFog: { value: new THREE.Color() },
    cityFogRange: { value: new THREE.Vector2() },
    // The far plane of the camera being rendered (horizon meshes only; set
    // from their onBeforeRender, see city-horizon.js).
    cityFar: { value: 420 },
    cityGlow: { value: 0 }
  };
  const cache = new Map();

  /**
   * @param {object} [options]
   * @param {boolean} [options.glowAlpha=true] vertex alpha marks glow corners
   * @param {boolean} [options.horizon=false] the horizon skirt (hills, outer
   *   ground): squeezed inside the far plane, hazed by height instead of the
   *   city haze so the ridges keep a silhouette.
   */
  function patch(material, { glowAlpha = true, horizon = false } = {}) {
    if (horizon) material.defines = { ...material.defines, CITY_HORIZON: '' };
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 vCityNormal;
          varying vec3 vCityView;
          #ifdef CITY_HORIZON
            uniform float cityFar;
            varying float vCityY;
          #endif`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec3 cityNormal = normal;
          #ifdef USE_INSTANCING
            cityNormal = mat3(instanceMatrix) * cityNormal;
          #endif
          vCityNormal = normalize(mat3(modelMatrix) * cityNormal);
          // View-space position, not its length: it interpolates exactly across
          // big triangles (the 2-triangle ground), the distance does not.
          vCityView = mvPosition.xyz;
          #ifdef CITY_HORIZON
            vCityY = (modelMatrix * vec4(transformed, 1.)).y;
            // Pull far vertices in along their view ray (same pixel, smaller
            // depth) so the skirt is never clipped by the far plane: 170 m in
            // the bedroom, 420 m in the flight. Monotonic, so overlapping
            // ridges keep their order.
            float cityKnee = cityFar * .86, cityRoom = cityFar * .97 - cityKnee;
            float cityDistance = length(mvPosition.xyz);
            if (cityDistance > cityKnee) {
              mvPosition.xyz *= (cityKnee + cityRoom * (1. - exp((cityKnee - cityDistance) / cityRoom))) / cityDistance;
              gl_Position = projectionMatrix * mvPosition;
            }
          #endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 citySunDir, citySunColor, citySky, cityGround, cityHaze, cityFog;
          uniform vec2 cityHazeRange, cityFogRange;
          uniform float cityGlow;
          varying vec3 vCityNormal;
          varying vec3 vCityView;
          #ifdef CITY_HORIZON
            varying float vCityY;
          #endif`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec3 n = normalize(vCityNormal);
            vec3 light = mix(cityGround, citySky, n.y * .5 + .5) + citySunColor * max(dot(n, citySunDir), 0.);
            float glow = 0.;
            #if defined( USE_COLOR_ALPHA ) && ${glowAlpha ? 1 : 0}
              glow = (1. - vColor.a) * cityGlow;
              diffuseColor.a = opacity;
            #endif
            diffuseColor.rgb = diffuseColor.rgb * light * (1. - glow) + diffuseColor.rgb * glow * 1.6;
            float cityDepth = length(vCityView);
            float haze = smoothstep(cityHazeRange.x, cityHazeRange.y, cityDepth) * .85;
            float fog = smoothstep(cityFogRange.x, cityFogRange.y, cityDepth);
            #ifdef CITY_HORIZON
              // Height-based distance fog: the valley floor and ridge feet
              // dissolve into the sky's horizon colour, while the crests stay
              // as soft hazy silhouettes instead of high-contrast cutouts.
              float crest = smoothstep(1., 58., vCityY);
              haze *= (1. - crest) * .30;
              fog = mix(fog, max(fog * .52, .26), crest);
            #endif
            diffuseColor.rgb = mix(diffuseColor.rgb, cityHaze, haze);
            diffuseColor.rgb = mix(diffuseColor.rgb, cityFog, fog);
          }`);
    };
    material.customProgramCacheKey = () => `wde-city-${glowAlpha ? 1 : 0}${horizon ? 'h' : ''}`;
    return material;
  }

  /**
   * Replace a loaded mesh material by the shared city version.
   *
   * `kind` ('plain' | 'instanced' | 'instancedColor') names how the mesh is
   * drawn. three bakes that into the program parameters and re-derives them
   * (getProgramCacheKey, a few dozen string builds) every time two consecutive
   * draws disagree, so one material shared by static chunks, instanced props
   * and coloured instances re-keyed ~35 draws per frame during the flight
   * (docs/fixes/perf-opening). One material per kind keeps every draw on the
   * cached program; the programs themselves are identical (same cache key).
   */
  function adopt(source, kind = 'plain') {
    const map = source.map ?? null;
    const key = (map?.uuid ?? 'flat') + (source.transparent ? 't' : 'o') + (kind === 'plain' ? '' : ':' + kind);
    if (cache.has(key)) return cache.get(key);
    const material = patch(new THREE.MeshBasicMaterial({
      map, vertexColors: true, transparent: source.transparent, side: THREE.FrontSide
    }));
    material.name = `city/${source.name || 'paint'}`;
    if (map) map.anisotropy = 4;
    cache.set(key, material);
    return material;
  }

  let currentTime = 0, parkSky = false;
  function applyAtmosphere() {
    const preset = CITY_TIMES[currentTime] ?? CITY_TIMES[0];
    uniforms.citySunDir.value.fromArray(preset.sun).normalize();
    uniforms.citySunColor.value.set(preset.sunColor).multiplyScalar(preset.sunStrength);
    uniforms.citySky.value.set(preset.sky).multiplyScalar(preset.ambient);
    uniforms.cityGround.value.set(preset.ground).multiplyScalar(preset.ambient);
    // The opening's park sky globe has a warm peach/mauve horizon; match the
    // city haze and fog to it so the distant wall and ground melt into the sky.
    uniforms.cityHaze.value.set(parkSky ? PARK_SKY.horizon : preset.haze);
    uniforms.cityHazeRange.value.set(parkSky ? 220 : preset.hazeNear, parkSky ? 400 : preset.hazeFar);
    uniforms.cityFog.value.set(parkSky ? PARK_SKY.horizon : preset.fog);
    uniforms.cityFogRange.value.set(parkSky ? 240 : preset.fogNear, parkSky ? 440 : preset.fogFar);
    uniforms.cityGlow.value = preset.glow;
  }
  function setTime(time) {
    currentTime = time;
    applyAtmosphere();
  }
  function setParkSky(on) {
    parkSky = Boolean(on);
    applyAtmosphere();
  }
  setTime(0);
  return { uniforms, patch, adopt, setTime, setParkSky, dispose() { for (const m of cache.values()) m.dispose(); } };
}
