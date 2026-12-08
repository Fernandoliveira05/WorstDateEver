/** World-space clipping on the inner hull and a true cross-section cap. The
 * back-face color also fills the surface when viewed through a clear wall. */
export function createLiquidSurface(THREE, profile) {
  const rings = profile.interior;
  const color = new THREE.Color(profile.color ?? 0x73b8cf);
  const center = { value: new THREE.Vector3() };
  const normal = { value: new THREE.Vector3(0, 1, 0) };
  const offset = { value: 0 };
  const foam = { value: .0035 };
  // The cross-section is the liquid, not foam: keep most of its colour and let
  // the narrow meniscus band add the bright rim.
  const top = { value: color.clone().lerp(new THREE.Color(0xffffff), .15) };
  // The liquid writes depth: the transparent shell is drawn after it, so the
  // front wall blends over the liquid and the back wall is occluded instead of
  // sorting through the fill.
  const material = new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: .21 });
  material.depthWrite = true;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { liquidCenter: center, liquidNormal: normal, liquidOffset: offset, foamWidth: foam, liquidTop: top });
    shader.vertexShader = 'varying vec3 liquidWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n liquidWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = `varying vec3 liquidWorld;
      uniform vec3 liquidCenter, liquidNormal, liquidTop;
      uniform float liquidOffset, foamWidth;
      ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float edge = dot(liquidWorld - liquidCenter, liquidNormal) - liquidOffset;
      if (edge > 0.00006) discard;
      float band = smoothstep(-foamWidth - fwidth(edge), -foamWidth + fwidth(edge), edge);
      diffuseColor.rgb = gl_FrontFacing
        ? mix(diffuseColor.rgb, mix(liquidTop, vec3(1.0), 0.55), band * 0.9)
        : liquidTop;`);
  };

  const segments = 24;
  const group = new THREE.Group();
  group.position.fromArray(profile.center);
  // Most vessels are upright; a few are authored leaning (see the audit tool).
  if (profile.rotation?.length === 4) group.quaternion.fromArray(profile.rotation);
  const hullGeometry = new THREE.LatheGeometry([
    new THREE.Vector2(0, rings[0][0]), ...rings.map(([y, r]) => new THREE.Vector2(r, y))
  ], segments);
  const hull = new THREE.Mesh(hullGeometry, material);
  // Draw the liquid before the see-through shell (renderOrder 2 in
  // liquid-runtime), at every camera angle.
  hull.renderOrder = 1;
  group.add(hull);

  // Each band has three edges per segment, so a clipped loop can have up to
  // 3 × segments cut points and 3 × segments − 2 fan triangles.  Size the cap
  // for that worst case; the previous 2 × segments triangles truncated the cap
  // on a tilted shoulder.
  const positions = new THREE.BufferAttribute(new Float32Array((rings.length - 1) * segments * 27), 3);
  positions.setUsage(THREE.DynamicDrawUsage);
  const capGeometry = new THREE.BufferGeometry().setAttribute('position', positions);
  const cap = new THREE.Mesh(capGeometry, new THREE.MeshBasicMaterial({
    color: top.value, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
  }));
  cap.renderOrder = 1;
  cap.frustumCulled = false;
  group.add(cap);

  // Some authored bottles only model the neck and shoulder as glass and bake
  // the body into the liquid; at a partial fill the air then has no wall.  The
  // same interior lathe draws the empty part as a clear inner wall.
  if (profile.innerGlass) {
    const air = new THREE.Mesh(hullGeometry, new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: .06, metalness: 0, transparent: true, opacity: .16,
      side: THREE.DoubleSide, depthWrite: false
    }));
    air.material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { liquidCenter: center, liquidNormal: normal, liquidOffset: offset });
      shader.vertexShader = 'varying vec3 liquidWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n liquidWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = `varying vec3 liquidWorld;
        uniform vec3 liquidCenter, liquidNormal;
        uniform float liquidOffset;
        ` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float edge = dot(liquidWorld - liquidCenter, liquidNormal) - liquidOffset;
        if (edge < -0.00006) discard;`);
    };
    air.renderOrder = 2;
    air.frustumCulled = false;
    group.add(air);
  }

  const slices = rings.map(([y, r]) => Array.from({ length: segments }, (_, i) => {
    const angle = i / segments * 2 * Math.PI;
    return new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r);
  }));
  const edges = slices.slice(1).map((upper, row) => {
    const lower = slices[row];
    return lower.flatMap((a, i) => {
      const next = (i + 1) % segments;
      return [[a, lower[next]], [upper[i], upper[next]], [a, upper[i]]];
    });
  });
  const x = new THREE.Vector3(), y = new THREE.Vector3(), middle = new THREE.Vector3();
  const relative = new THREE.Vector3();
  let lastOffset;
  const lastNormal = new THREE.Vector3();

  function update(worldCenter, worldNormal, localNormal, height, agitation, planeScale = 1) {
    center.value.copy(worldCenter);
    normal.value.copy(worldNormal);
    offset.value = height * planeScale;
    foam.value = .0035 + agitation * .0025;
    if (lastOffset === height && lastNormal.equals(localNormal)) return;
    lastNormal.copy(localNormal);
    lastOffset = height;
    x.set(Math.abs(localNormal.y) > .85 ? 1 : 0, Math.abs(localNormal.y) > .85 ? 0 : 1, 0);
    x.cross(localNormal).normalize();
    y.crossVectors(localNormal, x);
    let vertex = 0;
    for (const segment of edges) {
      const cut = [];
      for (const [a, b] of segment) {
        const da = localNormal.dot(a) - height, db = localNormal.dot(b) - height;
        if ((da < 0) === (db < 0)) continue;
        cut.push(a.clone().lerp(b, da / (da - db)));
      }
      if (cut.length < 3) continue;
      middle.set(0, 0, 0);
      for (const point of cut) middle.add(point);
      middle.multiplyScalar(1 / cut.length);
      const angle = p => { relative.copy(p).sub(middle); return Math.atan2(relative.dot(y), relative.dot(x)); };
      cut.sort((a, b) => angle(a) - angle(b));
      for (let i = 1; i < cut.length - 1; i++) {
        for (const p of [cut[0], cut[i], cut[i + 1]]) positions.setXYZ(vertex++, p.x, p.y, p.z);
      }
    }
    positions.needsUpdate = true;
    capGeometry.setDrawRange(0, vertex);
  }

  return { group, update };
}
