import { candyAtmosphere } from './candies.mjs';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { selectNearestLights } from './render-budget.mjs';
import { MIRROR_TEXTURE_SIZE, mirrorFacing, mirrorFrameDue, mirrorRenderInterval } from './mirror-budget.mjs';
import { authoredWalkSpeed } from './walk-speed.mjs';
import { mergeCharacterSkins } from './date/character-merge.mjs';
import { shareSkeletons } from './date/skeleton-share.mjs';
import { walkerAnimationInterval, walkerUpdateDue } from './street-walker-lod.mjs';
import skyPalette from '../content/shared/sky.json' with { type: 'json' };

function meshOf(object) {
  if (object?.isMesh) return object;
  return object?.children.find(child => child.isMesh);
}

export function createScenery(THREE, root, data, node, loadModel, streetLights, getViewer = null) {
  const rgb = hex => { const c = new THREE.Color(hex);
    return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
  const afternoon = new THREE.Color('#d9bcac');
  const daylight = new THREE.Color('#dfebf1');
  const moonlight = new THREE.Color('#9facd2');
  const lightByName = new Map();
  let time = 0;
  let clock = 0;
  let frame = 0;
  let effectsReduced = false;
  let candy;
  const amberTint = new THREE.Color('#ffc388');
  const roseTint = new THREE.Color('#f1aac9');
  const clearTint = new THREE.Color('#d9ebfb');

  // The shared outdoor city (bedroom-street.js) replaces the exported street:
  // its traffic, walkers' sidewalks and horizon come from src/city/.
  const city = root.userData.city ?? null;
  const ambient = new THREE.HemisphereLight(0xffe5c8, 0x766778, 1.3);
  root.add(ambient);
  ambient.layers.enable(27);
  const lights = data.lights.map(def => {
    const color = new THREE.Color().setRGB(...def.color, THREE.SRGBColorSpace);
    const light = def.type === 'Directional' ? new THREE.DirectionalLight(color, def.intensity)
      : def.type === 'Spot' ? new THREE.SpotLight(color, def.intensity * (def.night ? 6.0 : 4.8), def.range,
        THREE.MathUtils.degToRad(def.angle / 2), .58, 2)
      : new THREE.PointLight(color, def.intensity * 2.3, def.range, 2);
    light.position.fromArray(def.position);
    if (light.target) {
      light.target.position.fromArray(def.direction).multiplyScalar(3).add(light.position);
      root.add(light.target);
    }
    if (def.shadow && light.shadow && !def.night) {
      light.castShadow = true;
      const size = def.night ? 384 : 1024;
      light.shadow.mapSize.set(size, size);
      light.shadow.normalBias = .018;
      light.shadow.bias = -.00017;
      light.shadow.radius = 2;
    }
    // The two night street lamps only light the road outside the window.
    // Their shadow maps cost more than the faint pool they add, so they stay
    // as unshadowed spot lights.
    root.add(light);
    light.layers.enable(27);
    lightByName.set(def.name, light);
    return { def, light };
  });

  // Keep the authored room points (corridor, cold fill and bedside lamp).
  // The two shop-ceiling points sit 14 m outside the window and only repeat
  // the emissive shopfront; dropping them removes two per-fragment lights.
  const pointAnchor = new THREE.Vector3(0, 1.4, 0);
  const sceneryPoints = lights.map(entry => entry.light).filter(light => light.isPointLight);
  const nearbyPoints = sceneryPoints.filter(light => light.position.distanceToSquared(pointAnchor) < 8 * 8);
  const roomPoints = new Set(selectNearestLights(nearbyPoints, pointAnchor, 3));
  for (const light of sceneryPoints) if (!roomPoints.has(light)) light.visible = false;

  function shader(source, options = {}) {
    return new THREE.ShaderMaterial({
      vertexShader: options.vertexShader || `
        varying vec3 wpos; varying vec3 wnorm; varying vec2 st;
        void main() {
          wpos=(modelMatrix*vec4(position,1.)).xyz;
          wnorm=normalize(mat3(modelMatrix)*normal);
          st=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `uniform float dusk; uniform float hour; uniform float strength;
        varying vec3 wpos; varying vec3 wnorm; varying vec2 st; ${source}`,
      uniforms: { dusk: { value: 0 }, hour: { value: 0 }, strength: { value: 1 }, ...options.uniforms },
      side: options.side ?? THREE.FrontSide,
      transparent: Boolean(options.transparent), depthWrite: !options.transparent,
      blending: options.blending ?? THREE.NormalBlending
    });
  }

  const sky = shader(`
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    void main(){
      vec3 direction=normalize(wpos-cameraPosition);
      float az=atan(-direction.x,direction.z);
      float el=asin(clamp(direction.y,-1.,1.));
      vec2 p=vec2(az,el)*19.+vec2(0.,1.45);
      float v=smoothstep(1.4,8.8,p.y);
      vec3 col=mix(${rgb(skyPalette.golden.horizon)},${rgb(skyPalette.golden.zenith)},v);
      float sun=length((p-vec2(-6.05,4.15))*vec2(1.,1.07));
      col=mix(col,${rgb(skyPalette.golden.sun)},(1.-smoothstep(.3,2.8,sun))*.52);
      col=mix(col,${rgb(skyPalette.day.sun)},1.-smoothstep(.41,.44,sun));
      vec3 sunset=col;
      if(hour>1.5 || dusk>0.){
        col=mix(${rgb(skyPalette.night.horizon)},${rgb(skyPalette.night.zenith)},v);
        vec2 star=p*3.9;
        col+=.62*(1.-smoothstep(.027,.09,length(fract(star)-.5)))*step(.80,hash(floor(star)));
        vec2 moon=p-vec2(-4.63,6.32);
        float crescent=(1.-smoothstep(.29,.32,length(moon)))*smoothstep(.27,.31,length(moon-vec2(.14,.09)));
        col=mix(col,${rgb(skyPalette.day.star)},crescent);
        col=mix(sunset,col,hour>1.5 ? 1. : dusk);
      } else if(hour>.5) col=mix(${rgb(skyPalette.day.horizon)},${rgb(skyPalette.day.zenith)},v);
      gl_FragColor=vec4(col,1.);
    }`, { side: THREE.BackSide });
  // The sky box (±89 m around the room) is shaded by view direction only, so
  // it can travel with the eye: the opening flight starts 136 m out and would
  // otherwise leave it and see the void. Re-centred on the camera and sized to
  // its far plane every draw (no allocation); it writes no depth, so its size
  // never hides anything.
  function followCamera(object) {
    object.geometry.computeBoundingBox();
    const box = object.geometry.boundingBox;
    const centre = box.getCenter(new THREE.Vector3());
    const corner = box.max.distanceTo(centre) || 1;
    const offset = new THREE.Matrix4();
    object.frustumCulled = false;
    object.onBeforeRender = (_renderer, _scene, camera) => {
      const scale = camera.far * .9 / corner;
      const e = camera.matrixWorld.elements;
      offset.makeScale(scale, scale, scale).setPosition(e[12] - centre.x * scale, e[13] - centre.y * scale, e[14] - centre.z * scale);
      object.matrixWorld.copy(offset);
    };
  }
  const atmosphere = [];
  const mountainMeshes = [];
  for (const [id, effect] of Object.entries(data.specials)) {
    const meshes = [];
    node(id)?.traverse(object => { if (object.isMesh) meshes.push(object); });
    for (const object of meshes) {
      object.castShadow = false;
      object.receiveShadow = false;
      if (effect === 'GoldenSky') {
        object.material = sky;
        object.renderOrder = -100;
        sky.depthWrite = false;
        atmosphere.push(sky);
        if (city) followCamera(object);
      } else if (effect === 'MountainHaze') {
        if (city) continue;   // the city's own skyline and haze are the horizon
        // Collected below into one vertex-tinted mesh (13 groups, ~3 meshes
        // each, all sharing the same haze shader but a different tint).
        mountainMeshes.push(object);
      } else if (effect === 'ShopGlass') {
        object.material = shader(`
          void main(){
            vec3 eye=normalize(cameraPosition-wpos);
            vec3 normal=normalize(wnorm);
            float edge=pow(1.-clamp(abs(dot(eye,normal)),0.,1.),3.);
            float horizon=smoothstep(.025,.12,reflect(-eye,normal).y);
            float streak=clamp(1.-abs(wpos.y-wpos.x*.15-1.67)*10.,0.,1.)*.10;
            vec3 tint=mix(vec3(.11,.21,.23),vec3(.46,.61,.70),horizon)+streak;
            gl_FragColor=vec4(tint,.09+edge*.32+streak);
          }`, { transparent: true });
      } else if (effect === 'StreetLampHalo') {
        object.material = shader(`
          float glow(vec2 p,float f){return exp2(-dot(p,p)*f);}
          void main(){
            vec2 p=st*2.-1.;
            float fringe=(glow(p+vec2(.058,.025),37.)-glow(p-vec2(.058,.025),37.))*strength;
            vec3 rgb=vec3(1.,.64,.29)*(glow(p,95.)*.68+glow(p,9.)*.14);
            rgb+=vec3(max(fringe,0.),.03*abs(fringe),max(-fringe,0.)*.61)*.25;
            gl_FragColor=vec4(rgb*(1.-smoothstep(.65,1.,length(p))),1.);
          }`, { transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
            vertexShader: `varying vec2 st; varying vec3 wpos; varying vec3 wnorm;
              void main(){
                st=uv; wpos=(modelMatrix*vec4(0.,0.,0.,1.)).xyz; wnorm=vec3(0.,0.,1.);
                vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
                center.xy+=position.xy*length(modelMatrix[0].xyz);
                gl_Position=projectionMatrix*center;
              }`
          });
        atmosphere.push(object.material);
        object.renderOrder = 12;
      } else if (effect === 'StreetLightPool') {
        object.material = new THREE.ShaderMaterial({
          vertexShader: `attribute vec4 color; varying vec4 traced;
            void main(){traced=color; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `varying vec4 traced; void main(){gl_FragColor=vec4(traced.rgb,traced.a*.88);}`,
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
        });
        object.renderOrder = 1;
        if (!object.geometry.attributes.color) object.visible = false;
      } else if (effect === 'WindowAir') {
        object.material = shader(`
          void main(){
            float edge=smoothstep(0.,.24,st.x)*(1.-smoothstep(.76,1.,st.x));
            float depth=smoothstep(0.,.14,st.y)*(1.-smoothstep(.26,1.,st.y));
            gl_FragColor=vec4(1.,.76,.46,.14*edge*depth*strength*(1.-dusk));
          }`, { transparent: true, side: THREE.DoubleSide });
        atmosphere.push(object.material);
      }
    }
  }

  // One glacier-blue haze mesh for every mountain instead of one material per
  // group: the tint moves to a vertex attribute, so the shader and its uniforms
  // stay identical to before while 13 groups collapse into one draw.
  let mountainBatch = null;
  if (mountainMeshes.length) {
    const mountainMaterial = shader(`
      varying vec3 vTint;
      void main(){
        vec3 norm=normalize(wnorm)*(gl_FrontFacing ? 1. : -1.);
        float shade=dot(norm,vec3(.48,.78,-.39))*.25+.76;
        float depth=clamp((distance(wpos,cameraPosition)-20.)*.016,0.,1.);
        float haze=clamp(.16+depth*.4+.32*(1.-smoothstep(-.7,5.7,wpos.y)),0.,1.);
        vec3 air=hour>1.5 ? vec3(.14,.19,.31) : hour>.5 ? vec3(.54,.65,.73) : vec3(.62,.64,.68);
        vec3 rock=hour>1.5 ? vec3(.065,.083,.15) : vTint;
        gl_FragColor=vec4(mix(mix(rock*shade,air,haze),mix(vec3(.065,.083,.15)*shade,vec3(.14,.19,.31),haze),dusk),1.);
      }`, { side: THREE.DoubleSide, vertexShader: `
        attribute vec3 tint;
        varying vec3 wpos; varying vec3 wnorm; varying vec3 vTint; varying vec2 st;
        void main(){
          vTint=tint; st=vec2(0.);
          wpos=(modelMatrix*vec4(position,1.)).xyz;
          wnorm=normalize(mat3(modelMatrix)*normal);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }` });
    const copies = [];
    const exteriorGroup = root.getObjectByName('Exterior effects');
    root.updateMatrixWorld(true);
    const inverseExterior = new THREE.Matrix4().copy(exteriorGroup?.matrixWorld ?? root.matrixWorld).invert();
    const transform = new THREE.Matrix4();
    for (const object of mountainMeshes) {
      const name = object.material?.name ?? '';
      const meadow = name.includes('Meadow');
      const color = new THREE.Color('#' + (name.split('-').at(-1) || '9aa4a8'));
      const tint = meadow ? [.40, .49, .36] : [color.r, color.g, color.b].map(value => value ** .48);
      const source = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
      if (!source.attributes.normal) source.computeVertexNormals();
      const count = source.attributes.position.count;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) colors.set(tint, i * 3);
      const copy = new THREE.BufferGeometry();
      copy.setAttribute('position', source.attributes.position);
      copy.setAttribute('normal', source.attributes.normal);
      copy.setAttribute('tint', new THREE.BufferAttribute(colors, 3));
      transform.multiplyMatrices(inverseExterior, object.matrixWorld);
      copy.applyMatrix4(transform);
      copies.push(copy);
      object.visible = false;
    }
    const merged = mergeGeometries(copies, false);
    if (merged) {
      mountainBatch = new THREE.Mesh(merged, mountainMaterial);
      mountainBatch.name = 'Montanhas em uma malha';
      mountainBatch.castShadow = mountainBatch.receiveShadow = false;
      mountainBatch.matrixAutoUpdate = false;
      exteriorGroup?.add(mountainBatch);
      atmosphere.push(mountainMaterial);
    }
    for (const copy of copies) { copy.dispose(); }
  }

  // Render the bedroom and avatar in the mirror. The outdoor scene stays on the main camera.
  const outside = new Set([
    ...data.cars.map(car => car.id), ...data.signals.flat(), ...data.window.clouds,
    ...data.window.panes, ...data.window.mountains, ...data.window.birds.map(bird => bird.body),
    data.window.sky, data.window.fixtures, ...Object.keys(data.specials).filter(id => data.specials[id] === 'ShopGlass'),
    ...(mountainBatch ? [mountainBatch] : [])
  ].map(node));
  // The mirror pass only needs the room and the big furniture. Tiny props and
  // debris add draw calls to a 192x300 reflection barely anyone can resolve;
  // they keep rendering in the main pass. Skinned meshes (avatar/hands) stay.
  const addReflectionLayer = object => {
    if (outside.has(object) || object.name.startsWith('street_') || object.name === 'Neighborhood meshes' ||
      object === city?.group) return;
    if (object.isMesh && !object.isPoints) {
      const geometry = object.geometry;
      if (!geometry?.boundingSphere) geometry?.computeBoundingSphere?.();
      const radius = geometry?.boundingSphere?.radius ?? 1;
      if (object.isSkinnedMesh || radius >= .06) object.layers.enable(27);
    }
    for (const child of object.children) addReflectionLayer(child);
  };
  addReflectionLayer(root);
  const mirror = meshOf(node(data.mirror));
  let reflection, stereoMirror;
  if (mirror) {
    mirror.material = new THREE.MeshBasicMaterial({ visible: false });
    mirror.geometry.computeBoundingBox();
    const { min, max } = mirror.geometry.boundingBox;
    reflection = new Reflector(new THREE.PlaneGeometry(max.x - min.x, max.y - min.y),
      { color: 0xd0d4da, textureWidth: MIRROR_TEXTURE_SIZE.width,
        textureHeight: MIRROR_TEXTURE_SIZE.height, clipBias: .003, multisample: 0 });
    reflection.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, min.z - .001);
    reflection.rotation.y = Math.PI;
    mirror.add(reflection);
    stereoMirror = new THREE.Mesh(reflection.geometry, new THREE.MeshStandardMaterial({
      color: 0x687887, roughness: .32, metalness: .18
    }));
    stereoMirror.position.copy(reflection.position);
    stereoMirror.quaternion.copy(reflection.quaternion);
    stereoMirror.visible = false;
    mirror.add(stereoMirror);
    const renderReflection = reflection.onBeforeRender;
    const cameraFor = reflection._getReflectionCamera;
    reflection._getReflectionCamera = function (camera) {
      const reflected = cameraFor.call(this, camera);
      reflected.layers.set(27);
      reflected.layers.enable(26);
      return reflected;
    };
    let lastFrame = -1, lastCamera;
    const mirrorCameraPosition = new THREE.Vector3();
    const mirrorViewDirection = new THREE.Vector3();
    const mirrorWorldPosition = new THREE.Vector3();
    const mirrorBounds = new THREE.Box3();
    const mirrorFrustum = new THREE.Frustum();
    const mirrorClip = new THREE.Matrix4();
    const mirrorInverse = new THREE.Matrix4();
    reflection.onBeforeRender = function (renderer, sceneGraph, camera) {
      // Reflector changes the active framebuffer and viewport. Keep that
      // nested render outside the headset's stereo render pass.
      if (renderer.xr.isPresenting || (frame === lastFrame && camera === lastCamera)) return;
      // The reflection is pure waste while the glass is off-screen: only start
      // the nested render when the mirror actually intersects the view frustum.
      mirror.updateMatrixWorld();
      mirrorBounds.copy(mirror.geometry.boundingBox).applyMatrix4(mirror.matrixWorld);
      mirrorClip.multiplyMatrices(camera.projectionMatrix, mirrorInverse.copy(camera.matrixWorld).invert());
      if (!mirrorFrustum.setFromProjectionMatrix(mirrorClip).intersectsBox(mirrorBounds)) return;
      camera.getWorldPosition(mirrorCameraPosition);
      camera.getWorldDirection(mirrorViewDirection);
      reflection.getWorldPosition(mirrorWorldPosition);
      const distance = mirrorCameraPosition.distanceTo(mirrorWorldPosition);
      if (distance > 9) return;
      const facing = mirrorFacing(mirrorCameraPosition, mirrorViewDirection, mirrorWorldPosition);
      const interval = mirrorRenderInterval({ distance, facing });
      if (!mirrorFrameDue(frame, lastFrame, interval)) return;
      lastFrame = frame;
      lastCamera = camera;
      const { autoUpdate, needsUpdate } = renderer.shadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
      try { renderReflection.call(this, renderer, sceneGraph, camera); }
      finally {
        renderer.shadowMap.autoUpdate = autoUpdate;
        renderer.shadowMap.needsUpdate = needsUpdate;
      }
    };
  }

  function setImmersive(enabled) {
    if (!reflection) return;
    reflection.visible = !enabled;
    stereoMirror.visible = enabled;
  }

  const paneColors = data.window.panes.map(id => meshOf(node(id))).filter(Boolean);
  const clouds = data.window.clouds.map(id => {
    const object = node(id);
    if (city) {
      // Above the city's rooftops (they sat at 9 m, inside the blocks).
      object.position.add(new THREE.Vector3(0, 16, 28));
      object.scale.multiplyScalar(2.2);
    }
    return { object, origin: object.position.clone(), meshes: colorMeshes(object) };
  });
  function colorMeshes(object) {
    const meshes = [];
    object?.traverse(child => {
      if (!child.isMesh || Array.isArray(child.material)) return;
      child.material = child.material.clone();
      // These clones are animated per frame (traffic signals, car lamps,
      // clouds, window panes). Mark them so the material-merge pass leaves
      // their colour alone instead of folding them into a shared palette.
      child.material.wdeAnimated = true;
      if (child.material.color) meshes.push(child);
    });
    return meshes;
  }
  for (const pane of paneColors) { pane.material = pane.material.clone(); pane.material.wdeAnimated = true; }

  const cars = (city ? [] : data.cars).map(car => ({
    ...car, object: node(car.id), path: route(THREE, car.route, true), distance: car.Initial,
    speed: car.TopSpeed, spin: 0, wheels: car.wheels.map(node),
    lamps: { rear: car.rear.flatMap(id => colorMeshes(node(id))), front: car.front.flatMap(id => colorMeshes(node(id))) }
  }));
  const signals = data.signals.map(signal => signal.flatMap(id => colorMeshes(node(id))));
  const street = root.getObjectByName('Neighborhood meshes');
  const exterior = root.getObjectByName('Exterior effects');
  const streetPeople = new THREE.Group();
  streetPeople.name = 'Street pedestrians';
  root.add(streetPeople);
  const outsideGroups = [street, exterior, streetPeople, ...data.window.panes.map(node)].filter(Boolean);
  const windowBounds = new THREE.Box3();
  for (const id of data.curtains) {
    const curtain = node(id);
    if (curtain) windowBounds.expandByObject(curtain);
  }
  windowBounds.expandByScalar(.25);
  const windowInView = createWindowVisibility(THREE, windowBounds, { roofY: (city?.window?.room?.max?.[1] ?? Infinity) + .3 });
  let inCorridor = false;
  let exteriorVisible = true;
  function updateExterior(xrCamera) {
    const visible = !inCorridor && windowInView(xrCamera?.cameras ?? []);
    exteriorVisible = visible;
    let changed = false;
    for (const part of outsideGroups) {
      if (part.visible === visible) continue;
      part.visible = visible;
      changed = true;
    }
    return changed;
  }
  // Two walkers instead of four: each pedestrian is 14-15 skinned draw calls
  // (one per body part/material) and all four routes are visible at once from
  // the window. Keep the two nearest silhouettes; the rest of the street traffic
  // (cars, signals, birds) still sells the neighbourhood through the glass.
  const walkers = data.walkers.slice(0, 2).map((def, i) => city?.walks[i] ? { ...def, route: city.walks[i] } : def).map(def => {
    const object = new THREE.Group();
    object.name = def.name;
    streetPeople.add(object);
    object.visible = false;
    const pedestrian = { ...def, path: route(THREE, def.route, false), object,
      // Match clip playback to the model's own stride so the street walkers do
      // not foot-slide when their authored speed differs from def.Speed.
      walkScale: def.Speed / authoredWalkSpeed(def.model) };
    loadModel(`Characters/${def.model}`).then(({ scene: model, animations }) => {
      fitCharacter(THREE, object, model, def.height);
      if (def.Postal) postalAccessories(THREE, model);
      // A street walker is a distant silhouette through the window (8-25 m),
      // so its 14-15 flat-colour skinned pieces become one skinned draw call,
      // exactly like the venue characters (character-merge.mjs). The skeleton
      // is shared first, then the material colours are baked per vertex.
      shareSkeletons(model);
      mergeCharacterSkins(THREE, model, { name: `${def.name} merged` });
      model.traverse(part => {
        if (!part.isMesh) return;
        part.castShadow = true;
        part.receiveShadow = true;
      });
      const walk = animations.find(clip => clip.name.endsWith('|Walk') || clip.name === 'Walk');
      if (walk) {
        pedestrian.mixer = new THREE.AnimationMixer(model);
        pedestrian.mixer.clipAction(walk).play();
      }
    }).catch(console.error);
    return pedestrian;
  });

  const birds = data.window.birds.map(bird => ({
    object: node(bird.body), left: node(bird.left), right: node(bird.right),
    origin: node(bird.body).position.clone()
  }));

  const moonSun = new THREE.Color('#b1c4ff');
  const nightCloud = new THREE.Color('#343e60');
  function setDusk(progress) {
    for (const material of atmosphere) material.uniforms.dusk.value = progress;
    const effect = candyAtmosphere(candy, effectsReduced);
    ambient.color.copy(afternoon).lerp(moonlight, progress)
      .lerp(amberTint, effect.amber * .29).lerp(roseTint, effect.rose * .22)
      .lerp(clearTint, effect.clarity * .27);
    ambient.intensity = 1.45 - .89 * progress + effect.amber * .10;
    for (const { light, def } of lights) {
      if (def.name === 'Sol pela janela') {
        light.color.set('#ffd499').lerp(moonSun, progress);
        light.intensity = 23.8 - 21.3 * progress;
      }
      if (def.name === 'Preenchimento do quarto') light.intensity = 2.3 - 2.02 * progress;
    }
    for (const cloud of clouds) for (const mesh of cloud.meshes)
      mesh.material.color.set('#edd0b2').lerp(nightCloud, progress);
  }

  function setTime(next, reduced) {
    time = next;
    effectsReduced = reduced;
    const night = time === 2;
    streetLights?.(night, time);
    const day = time === 1;
    node(data.window.fixtures).visible = night;
    node(data.window.beams).visible = time === 0;
    for (const material of atmosphere) {
      material.uniforms.dusk.value = 0;
      material.uniforms.hour.value = time;
      material.uniforms.strength.value = reduced ? .37 : 1;
    }
    const effect = candyAtmosphere(candy, reduced);
    ambient.color.copy(night ? moonlight : day ? daylight : afternoon)
      .lerp(amberTint, effect.amber * .29).lerp(roseTint, effect.rose * .22)
      .lerp(clearTint, effect.clarity * .27);
    ambient.intensity = (night ? .56 : day ? 1.64 : 1.45) + effect.amber * .10;
    for (const { light, def } of lights) {
      if (def.night) light.visible = night;
      if (def.name === 'Sol pela janela') {
        light.color.set(night ? '#b1c4ff' : day ? '#ffefcc' : '#ffd499');
        light.intensity = night ? 2.5 : day ? 12 : 23.8;
      }
      if (def.name === 'Preenchimento do quarto') {
        // A-Frame's injected daylight directional is muted in the bedroom (see
        // setDefaultFill), so the authored room fill carries its diffuse to
        // keep the day from visibly darkening.
        light.intensity = night ? .28 : 2.3;
      }
    }
    for (const cloud of clouds) for (const mesh of cloud.meshes)
      mesh.material.color.set(night ? '#343e60' : day ? '#f0eee2' : '#edd0b2');
    for (const pane of paneColors) pane.material.color?.set(night ? '#f5a358' : '#617988');
    for (const bird of birds) bird.object.visible = !night;
  }

  function tick(delta) {
    clock += delta;
    frame++;
    if (exteriorVisible) city?.tick(delta);
    const phase = clock % 29;
    const stage = phase < 18 ? 0 : phase < 20 ? 1 : 2;
    const lampColors = [0xd72413, 0xffaa28, 0x35d06b];
    for (const group of signals) group.forEach((lamp, index) =>
      lamp.material.color.setHex(lampColors[index]).multiplyScalar(index === 2 - stage ? 1 : .19));
    for (const car of cars) {
      const toStop = wrap(car.Stop - car.distance, car.path.length);
      const stopping = stage !== 0 && toStop < 12;
      const desired = stopping ? Math.min(car.TopSpeed, Math.sqrt(5.7 * toStop)) : car.TopSpeed;
      const old = car.speed;
      car.speed += THREE.MathUtils.clamp(desired - old, -5.6 * delta, 2.35 * delta);
      const step = Math.min(car.speed * delta, stopping ? toStop : Infinity);
      if (stopping && step >= toStop) car.speed = 0;
      car.distance = wrap(car.distance + step, car.path.length);
      const here = car.path.at(car.distance);
      const there = car.path.at(car.distance + .55);
      const heading = there.sub(here);
      car.object.position.copy(here);
      car.object.rotation.y = Math.atan2(heading.x, heading.z);
      car.spin = wrap(car.spin + step / car.WheelRadius, Math.PI * 2);
      for (const wheel of car.wheels) wheel.rotation.x = car.spin;
      for (const lamp of car.lamps.rear) lamp.material.color.setHex(
        car.speed < old - .015 || car.speed < .1 || time === 2 ? 0xec3028 : 0x401212);
      for (const lamp of car.lamps.front) lamp.material.color.setHex(time === 2 ? 0xffe5a9 : 0x8a8070);
    }
    for (const walker of walkers) {
      const travel = walker.path.length / walker.Speed;
      const along = (clock + walker.Phase) % (travel + walker.Rest);
      walker.object.visible = along < travel;
      if (!walker.object.visible) continue;
      const point = walker.path.at(walker.Speed * along);
      const distance = walker.Speed * along;
      const before = walker.path.at(Math.max(0, distance - .24));
      const after = walker.path.at(distance + .36);
      const pathForward = after.sub(before);
      walker.object.position.copy(point);
      walker.object.rotation.y = Math.atan2(pathForward.x, pathForward.z);
      // Distant silhouettes: throttle the walk cycle (see street-walker-lod.mjs).
      // When the whole exterior is out of view (the player has turned away from
      // the window or mirror) there is no render pass to skin the walkers, so
      // skip the mixer/bone update entirely until the street is seen again.
      if (!exteriorVisible) continue;
      const viewer = getViewer?.();
      const gap = walkerAnimationInterval(viewer ? viewer.position.distanceTo(point) : 16);
      if (walkerUpdateDue(clock, walker.lastWalkAt, gap)) {
        walker.mixer?.setTime(along * walker.walkScale);
        walker.lastWalkAt = clock;
      }
    }
    clouds.forEach(({ object, origin }, i) => {
      object.position.x = origin.x - 12 + wrap(12 + clock * (.24 + i % 3 * .035), 32);
    });
    if (time !== 2) birds.forEach(({ object, left, right, origin }, i) => {
      const age = clock + .47 * i;
      object.position.x = -9 + wrap(age * 1.07 + 4.2, 19);
      object.position.y = origin.y + Math.sin(age * 1.4) * .13;
      const flap = Math.sin(age * 17) * (.44 + .33 * Math.sin(age * 2.1));
      left.rotation.x = flap;
      right.rotation.x = -flap;
    });
  }

  setTime(0, false);
  return {
    tick, setTime, setDusk, setImmersive, updateExterior, cars, walkers, birds, clouds,
    setCorridor(active) { inCorridor = active; },
    setCandy(next) {
      if (candy === next) return;
      candy = next;
      setTime(time, effectsReduced);
    },
    setAftermath(active) {
      lightByName.get('Luz ambiente fria')?.color.set(active && !effectsReduced ? '#aa5689' : '#b5c6dc');
    },
    get time() { return time; }, get reduced() { return effectsReduced; }
  };
}

export function createWindowVisibility(THREE, bounds, { roofY = Infinity } = {}) {
  const frustum = new THREE.Frustum();
  const clipFromWorld = new THREE.Matrix4();
  return eyes => {
    if (bounds.isEmpty() || !eyes.length) return true;
    // One eye can see the window at the edge of its view before the other.
    // Keep the exterior visible if the viewer gets close to the wall opening,
    // or is above the roof (the opening flight in a headset).
    return eyes.some(eye => {
      if (eye.matrixWorld.elements[14] >= bounds.min.z) return true;
      if (eye.matrixWorld.elements[13] >= roofY) return true;
      clipFromWorld.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      return frustum.setFromProjectionMatrix(clipFromWorld).intersectsBox(bounds);
    });
  };
}

function wrap(t, length) { return ((t % length) + length) % length; }

export function route(THREE, points, closed) {
  const vertices = points.map(p => new THREE.Vector3(...p));
  const segments = [];
  let length = 0;
  for (let i = 0; i < vertices.length - (closed ? 0 : 1); i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const segment = a.distanceTo(b);
    segments.push({ a, b, start: length, end: length + segment, segment });
    length += segment;
  }
  return {
    length,
    at(distance) {
      const t = closed ? wrap(distance, length) : Math.min(distance, length);
      const section = segments.find(edge => t <= edge.end) ?? segments.at(-1);
      return section.a.clone().lerp(section.b, (t - section.start) / section.segment);
    }
  };
}

export function fitCharacter(THREE, parent, model, height) {
  // Keep these bounds in model space even if an asynchronous load finished mid-route.
  model.updateWorldMatrix(true, true);
  let bounds = new THREE.Box3().setFromObject(model, true);
  model.scale.multiplyScalar(height / Math.max(bounds.max.y - bounds.min.y, .1));
  model.updateWorldMatrix(true, true);
  bounds = new THREE.Box3().setFromObject(model, true);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
  parent.add(model);
  model.updateWorldMatrix(true, true);
}

function postalAccessories(THREE, model) {
  const head = model.getObjectByName('Head');
  const torso = model.getObjectByName('Chest');
  if (!head || !torso) return;
  const scale = head.getWorldScale(new THREE.Vector3()).x;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(.113 / scale, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x40566e, roughness: .8 }));
  cap.scale.y = .37;
  cap.position.y = .123 / scale;
  head.add(cap);
  const bag = new THREE.Mesh(new THREE.BoxGeometry(.16 / scale, .21 / scale, .10 / scale),
    new THREE.MeshStandardMaterial({ color: 0x4e5765, roughness: .78 }));
  bag.position.set(.23 / scale, -.24 / scale, .04 / scale);
  torso.add(bag);
}
