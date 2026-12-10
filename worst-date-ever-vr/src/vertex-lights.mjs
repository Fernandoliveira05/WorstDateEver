/**
 * Vertex-evaluated secondary lights: one real-time (per-fragment) light per
 * scene, every other light evaluated per vertex.
 *
 * Meta's WebXR guidance is to keep at most one real-time light. The rooms
 * still need the authored lamps, fills and effect lights, so instead of
 * dropping them they are demoted: their Lambert term (the same
 * `dotNL * color * getDistanceAttenuation * spotAttenuation` three.js uses
 * per fragment) is computed once per vertex and interpolated. On the Quest's
 * fill-bound GPU that moves the cost from ~4M fragments x lights per eye to
 * the few hundred thousand vertices of the visible meshes.
 *
 * The work is injected into three's shared shader chunks, so every lit
 * built-in material (standard, physical, lambert, phong, toon) and every
 * material that patches those with onBeforeCompile gets it with no
 * per-material state. That matters: the bedroom batching only merges meshes
 * whose materials have no own `onBeforeCompile`.
 *
 * All slot data lives in one shared Float32Array uniform. UniformsUtils.clone
 * keeps typed arrays by reference, so every program reads the same buffer and
 * a lamp switching on, the day/night cycle or a light moving costs a buffer
 * write, never a program recompile.
 *
 * Kept free of a three.js import so the selection logic can be unit tested.
 */

export const VERTEX_LIGHT_SLOTS = 8;
const FLOATS_PER_SLOT = 16;

// slot layout (4 x vec4):
//   [0] xyz position (point/spot) or unit direction towards the light (directional), w kind
//   [1] rgb colour * intensity
//   [2] x cutoff distance, y decay, z cos(angle), w cos(angle * (1 - penumbra))
//   [3] xyz unit spot axis pointing towards the light
export const KIND = Object.freeze({ off: 0, point: 1, spot: 2, directional: 3 });

const PARS_VERTEX = /* glsl */`
#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON )
uniform vec4 wdeVertexLights[ ${VERTEX_LIGHT_SLOTS * 4} ];
varying vec3 vWdeLightFront;
#ifdef DOUBLE_SIDED
varying vec3 vWdeLightBack;
#endif
float wdeDistanceAttenuation( const in float d, const in float cutoff, const in float decay ) {
	float falloff = 1.0 / max( pow( d, decay ), 0.01 );
	if ( cutoff > 0.0 ) falloff *= pow2( saturate( 1.0 - pow4( d / cutoff ) ) );
	return falloff;
}
void wdeEvaluateVertexLights( const in vec4 world, const in vec3 viewNormal ) {
	// transformedNormal is in view space; viewMatrix is orthonormal.
	vec3 n = normalize( ( vec4( viewNormal, 0.0 ) * viewMatrix ).xyz );
	vec3 front = vec3( 0.0 );
	vec3 back = vec3( 0.0 );
	for ( int i = 0; i < ${VERTEX_LIGHT_SLOTS}; i ++ ) {
		vec4 head = wdeVertexLights[ i * 4 ];
		if ( head.w < 0.5 ) continue;
		vec3 color = wdeVertexLights[ i * 4 + 1 ].rgb;
		vec3 direction = head.xyz;
		if ( head.w < 2.5 ) {
			vec4 shape = wdeVertexLights[ i * 4 + 2 ];
			vec3 toLight = head.xyz - world.xyz;
			float d = length( toLight );
			direction = toLight / max( d, 1e-5 );
			color *= wdeDistanceAttenuation( d, shape.x, shape.y );
			if ( head.w > 1.5 ) color *= smoothstep( shape.z, shape.w, dot( direction, wdeVertexLights[ i * 4 + 3 ].xyz ) );
		}
		float nl = dot( n, direction );
		front += color * max( nl, 0.0 );
		back += color * max( - nl, 0.0 );
	}
	vWdeLightFront = front;
	#ifdef DOUBLE_SIDED
		vWdeLightBack = back;
	#endif
}
#endif
`;

const WORLDPOS_VERTEX = /* glsl */`
#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON )
	{
		// batchingMatrix is local to main(), so the world position is built here.
		vec4 wdeWorld = vec4( transformed, 1.0 );
		#ifdef USE_BATCHING
			wdeWorld = batchingMatrix * wdeWorld;
		#endif
		#ifdef USE_INSTANCING
			wdeWorld = instanceMatrix * wdeWorld;
		#endif
		#ifdef HAS_NORMAL
			wdeEvaluateVertexLights( modelMatrix * wdeWorld, transformedNormal );
		#else
			// No normals: three shades it flat from derivatives; a zero vertex
			// normal would make the demoted lights NaN, so they skip it.
			vWdeLightFront = vec3( 0.0 );
			#ifdef DOUBLE_SIDED
				vWdeLightBack = vec3( 0.0 );
			#endif
		#endif
	}
#endif
`;

// Same guard as the vertex side: ShadowMaterial's fragment shader includes
// lights_pars_begin too, without a matching vertex varying.
const PARS_FRAGMENT = /* glsl */`
#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON )
varying vec3 vWdeLightFront;
#ifdef DOUBLE_SIDED
varying vec3 vWdeLightBack;
#endif
#endif
`;

// Same slot as three's RE_Direct diffuse term, so AO maps and light maps
// treat the demoted lights exactly like the per-fragment ones they replace.
// Standard/Physical take the metalness-weighted diffuseContribution (as
// three's RE_Direct_Physical does), so metals get no Lambert term.
const LIGHTS_FRAGMENT_END = /* glsl */`
#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON )
	#ifdef STANDARD
		vec3 wdeAlbedo = material.diffuseContribution;
	#else
		vec3 wdeAlbedo = material.diffuseColor;
	#endif
	#ifdef DOUBLE_SIDED
		reflectedLight.directDiffuse += ( gl_FrontFacing ? vWdeLightFront : vWdeLightBack ) * BRDF_Lambert( wdeAlbedo );
	#else
		reflectedLight.directDiffuse += vWdeLightFront * BRDF_Lambert( wdeAlbedo );
	#endif
#endif
`;

const LIT_SHADERS = ['standard', 'physical', 'lambert', 'phong', 'toon'];

/**
 * Patch three's chunks and ShaderLib once. Must run before the first lit
 * material compiles. Returns the shared slot buffer.
 */
export function installVertexLights(THREE) {
  if (THREE.ShaderChunk.__wdeVertexLights) return THREE.ShaderChunk.__wdeVertexLights;
  const buffer = new Float32Array(VERTEX_LIGHT_SLOTS * FLOATS_PER_SLOT);
  const chunk = THREE.ShaderChunk;
  chunk.shadowmap_pars_vertex = chunk.shadowmap_pars_vertex + PARS_VERTEX;
  chunk.worldpos_vertex = chunk.worldpos_vertex + WORLDPOS_VERTEX;
  chunk.lights_pars_begin = chunk.lights_pars_begin + PARS_FRAGMENT;
  chunk.lights_fragment_end = chunk.lights_fragment_end + LIGHTS_FRAGMENT_END;
  for (const id of LIT_SHADERS) {
    const shader = THREE.ShaderLib[id];
    // Typed arrays survive UniformsUtils.clone by reference: one buffer for all programs.
    if (shader) shader.uniforms.wdeVertexLights = { value: buffer };
  }
  Object.defineProperty(chunk, '__wdeVertexLights', { value: buffer, enumerable: false });
  return buffer;
}

export function lightKindOf(light) {
  if (light.isDirectionalLight) return KIND.directional;
  if (light.isSpotLight) return KIND.spot;
  if (light.isPointLight) return KIND.point;
  return KIND.off;
}

const position = light => light.matrixWorld?.elements ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Write the selected lights into the slot buffer. `lights` must already be
 * ordered by priority; extra lights beyond the slot count are ignored.
 */
export function writeVertexLights(buffer, lights) {
  buffer.fill(0);
  const count = Math.min(lights.length, VERTEX_LIGHT_SLOTS);
  for (let slot = 0; slot < count; slot++) {
    const light = lights[slot];
    const o = slot * FLOATS_PER_SLOT;
    const kind = lightKindOf(light);
    const m = position(light);
    const intensity = Number(light.intensity ?? 1);
    buffer[o + 4] = light.color.r * intensity;
    buffer[o + 5] = light.color.g * intensity;
    buffer[o + 6] = light.color.b * intensity;
    if (kind === KIND.directional || kind === KIND.spot) {
      const t = position(light.target ?? {});
      let x = m[12] - t[12], y = m[13] - t[13], z = m[14] - t[14];
      const length = Math.hypot(x, y, z) || 1;
      x /= length; y /= length; z /= length;
      if (kind === KIND.directional) {
        buffer[o] = x; buffer[o + 1] = y; buffer[o + 2] = z;
      } else {
        buffer[o + 12] = x; buffer[o + 13] = y; buffer[o + 14] = z;
      }
    }
    if (kind !== KIND.directional) {
      buffer[o] = m[12]; buffer[o + 1] = m[13]; buffer[o + 2] = m[14];
      buffer[o + 8] = Number(light.distance ?? 0);
      buffer[o + 9] = Number(light.decay ?? 2);
    }
    if (kind === KIND.spot) {
      buffer[o + 10] = Math.cos(light.angle);
      buffer[o + 11] = Math.cos(light.angle * (1 - light.penumbra));
    }
    buffer[o + 3] = kind;
  }
  return count;
}
