// The light as a headset's own chip can take it. three.js works it out for every dot as a film would, and on a Quest that's
// most of what a picture costs. In a headset with a chip of its own, and nowhere else, it's worked out shorter, to the same
// look (meta/test/vr-lite.test.mjs):
//   the sky on a surface   nine colors read from a place's reflections once, instead of a look into them for every dot
//   its shine              rough: the same nine; polished: one look, not two
//   a matt surface         (MATT: stone, plaster, wood, earth) its faint gloss in one short sum, the sky's from a curve
//   shadows                four looks at a fixed spread, instead of five thrown by a dice (that made them crawl in VR)
//
//   LITE                   what goes in place of three.js's own chunks (draw.js dressed())
//   matt(m)                whether a material of three.js's own is one of the matt ones
//   skyIn(renderer, scene) the nine colors of what a scene reflects now, for every shader there is
import * as THREE from "three";

const C = THREE.ShaderChunk;
/** One replacement that has to be there (another three.js: the test says so, and the headset gets three.js's own). */
const swap = (text, from, to) => (text.includes(from) ? text.replace(from, () => to) : ((LITE_OK.is = false), text));
export const LITE_OK = { is: true };

const NINE = new Float32Array(27);
/** What every lit shader has for it (three.js copies its numbers for each material, but not a list like this: they all share it). */
export const uniforms = { vrSky: { value: NINE } };

const ENV = /* glsl */ `#ifdef USE_ENVMAP
	#if defined( ENVMAP_TYPE_CUBE_UV ) && ! defined( OWN_ENV )
		uniform vec3 vrSky[ 9 ];
		vec3 skyOn( const in vec3 n ) {
			return max( vrSky[ 0 ] + vrSky[ 1 ] * n.y + vrSky[ 2 ] * n.z + vrSky[ 3 ] * n.x + vrSky[ 4 ] * ( n.x * n.y ) + vrSky[ 5 ] * ( n.y * n.z ) + vrSky[ 6 ] * ( 3.0 * n.z * n.z - 1.0 ) + vrSky[ 7 ] * ( n.x * n.z ) + vrSky[ 8 ] * ( n.x * n.x - n.y * n.y ), vec3( 0.0 ) );
		}
	#endif
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 n = envMapRotation * transformNormalByInverseViewMatrix( normal, viewMatrix );
			#ifdef OWN_ENV
				return PI * textureCubeUV( envMap, n, 1.0 ).rgb * envMapIntensity;
			#else
				return PI * skyOn( n ) * envMapIntensity;
			#endif
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#if defined( ENVMAP_TYPE_CUBE_UV ) && ! defined( MATT )
			vec3 r = reflect( - viewDir, normal );
			r = envMapRotation * transformDirectionByInverseViewMatrix( normalize( mix( r, normal, pow4( roughness ) ) ), viewMatrix );
			#ifndef OWN_ENV
				if ( roughness > 0.6 ) return skyOn( r ) * envMapIntensity;
			#endif
			return textureCubeUV( envMap, r, roughness ).rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
`;
const PHYSICAL = /* glsl */ `
#ifdef MATT
	#undef RE_Direct
	#undef RE_IndirectDiffuse
	#undef RE_IndirectSpecular
	// (a rough surface: the light it takes in, and the faint gloss it has beside that, which is most of what you see of dark
	// asphalt against the sun. Under a lamp or the sun three.js's own sum, with a shorter share for what its own bumps hide;
	// under the sky curves through what that sum comes to from all around)
	void RE_Direct_Matt( const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cc, const in PhysicalMaterial m, inout ReflectedLight o ) {
		vec3 h = normalize( l.direction + v ), c = m.diffuseContribution;
		float nl = saturate( dot( n, l.direction ) ), nv = saturate( dot( n, v ) ), nh = saturate( dot( n, h ) ), vh = saturate( dot( v, h ) ), a = m.roughness * m.roughness, a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.0;
		c += ( 0.04 + 0.96 * exp2( ( - 5.55473 * vh - 6.98316 ) * vh ) ) * a2 * 0.5 / max( d * d * mix( 2.0 * nl * nv, nl + nv, a ), 1e-4 );
		#ifdef USE_SHEEN
			float i = 1.0 / ( m.sheenRoughness * m.sheenRoughness );
			c = c * ( 1.0 - max3( m.sheenColor ) * IBLSheenBRDF( n, v, m.sheenRoughness ) ) + m.sheenColor * ( ( 2.0 + i ) * pow( max( 1.0 - nh * nh, 0.0078125 ), i * 0.5 ) * 0.125 / max( nl + nv - nl * nv, 0.25 ) );
		#endif
		o.directDiffuse += nl * RECIPROCAL_PI * l.color * c;
	}
	void RE_IndirectDiffuse_Matt( const in vec3 irradiance, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cc, const in PhysicalMaterial m, inout ReflectedLight o ) {
		o.indirectDiffuse += irradiance * RECIPROCAL_PI * m.diffuseContribution;
	}
	void RE_Sky_Matt( const in vec3 irradiance, const in vec3 n, const in vec3 v, const in PhysicalMaterial m, inout ReflectedLight o ) {
		float f = 1.0 - saturate( dot( n, v ) ), s = 0.063 - 0.05 * m.roughness + 0.063 * f * f * f;
		vec3 c = m.diffuseContribution * ( 1.0 - s ) + s;
		#ifdef USE_SHEEN
			float e = IBLSheenBRDF( n, v, m.sheenRoughness );
			c = c * ( 1.0 - max3( m.sheenColor ) * e ) + m.sheenColor * e;
		#endif
		o.indirectDiffuse += irradiance * RECIPROCAL_PI * c;
	}
	#define RE_Direct				RE_Direct_Matt
	#define RE_IndirectDiffuse		RE_IndirectDiffuse_Matt
	#define RE_IndirectSpecular( radiance, irradiance, ccRadiance, p, n, v, cc, m, o ) RE_Sky_Matt( irradiance, n, v, m, o )
#endif`;
const TAP = (x, y) => `texture( shadowMap, vec3( shadowCoord.xy + vec2( ${x}, ${y} ) * radius, shadowCoord.z ) )`;
const FIVE = C.shadowmap_pars_fragment.match(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \([\s\S]*?\) \* 0\.2;/)?.[0] ?? "\u0000";

export const LITE = {
	envmap_physical_pars_fragment: ENV + C.envmap_physical_pars_fragment.slice(C.envmap_physical_pars_fragment.indexOf("#ifdef USE_RETROREFLECTION")),
	lights_physical_pars_fragment: C.lights_physical_pars_fragment + PHYSICAL,
	cube_uv_reflection_fragment: swap(C.cube_uv_reflection_fragment, "float mipF = fract( mip );", "if ( true ) return vec4( bilinearCubeUV( envMap, sampleDir, floor( mip + 0.5 ) ), 1.0 );\n\t\tfloat mipF = fract( mip );"),
	shadowmap_pars_fragment: swap(C.shadowmap_pars_fragment, FIVE, `shadow = ( ${[[-0.25, -0.75], [0.75, -0.25], [0.25, 0.75], [-0.75, 0.25]].map((p) => TAP(...p)).join(" + ")} ) * 0.25;`),
};

/** A material of three.js's own (nobody has put a hand to its shader) that's rough all over and no metal. */
export const matt = (m) => m.isMeshStandardMaterial === true && m.roughness >= 0.72 && m.metalness <= 0.05 && !m.roughnessMap && !m.metalnessMap && !(m.sheen > 0) && !(m.clearcoat > 0) && !(m.transmission > 0) && !(m.iridescence > 0);

/* ---------- the nine colors ---------- */
const N = 8, DIRS = []; // (8 × 8 ways to look, spread evenly)
for (let i = 0; i < N * N; i++) {
	const y = 1 - (2 * (i + 0.5)) / (N * N), r = Math.sqrt(1 - y * y), a = i * 2.399963229728653;
	DIRS.push([Math.cos(a) * r, y, Math.sin(a) * r]);
}
const of9 = ([x, y, z]) => [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y];
const READ = 1 / (N * N), SIZE = [1, 1 / 3, 1 / 3, 1 / 3, 1 / 15, 1 / 15, 4 / 5, 1 / 15, 4 / 15]; // (what each of the nine comes to with itself, over all ways)
/** From what's seen each way (rgb …, `step` numbers a way) to the nine colors. */
export function nine(px, step = 4, out = new Float32Array(27)) {
	out.fill(0);
	DIRS.forEach((d, i) => of9(d).forEach((k, j) => { for (let c = 0; c < 3; c++) out[j * 3 + c] += (px[i * step + c] * k * READ) / SIZE[j]; }));
	return out;
}
/** What the nine say comes from a way: for the tests. */
export const seenIn = (n9, d) => [0, 1, 2].map((c) => Math.max(0, of9(d).reduce((s, k, j) => s + k * n9[j * 3 + c], 0)));
let had = null;
const kept = new WeakMap(); // texture → its nine
/** The nine colors of what a scene reflects now. Read from the chip once for each of them (it's waited for: while a place is made ready). */
export function skyIn(r, scene) {
	const t = scene.environment;
	if (!t || t === had) return;
	had = t;
	if (kept.has(t)) return void NINE.set(kept.get(t));
	const h = t.image?.height ?? 0, max = Math.log2(h) - 2, to = new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, depthBuffer: false }), was = { rt: r.getRenderTarget(), auto: r.autoClear };
	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
		depthTest: false, depthWrite: false, toneMapped: false, uniforms: { envMap: { value: t }, way: { value: DIRS.map((d) => new THREE.Vector3(...d)) } },
		vertexShader: "void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
		fragmentShader: `#include <common>\n#define ENVMAP_TYPE_CUBE_UV\n#define CUBEUV_TEXEL_WIDTH ${1 / (3 * Math.max(2 ** max, 112))}\n#define CUBEUV_TEXEL_HEIGHT ${1 / h}\n#define CUBEUV_MAX_MIP ${max.toFixed(1)}\n#include <cube_uv_reflection_fragment>\nuniform sampler2D envMap; uniform vec3 way[ ${N * N} ];\nvoid main() { ivec2 p = ivec2( gl_FragCoord.xy ); gl_FragColor = vec4( textureCubeUV( envMap, way[ p.y * ${N} + p.x ], 1.0 ).rgb, 1.0 ); }`,
	}));
	quad.frustumCulled = false;
	const px = new Uint16Array(N * N * 4);
	try {
		r.setRenderTarget(to), (r.autoClear = false), r.render(quad, new THREE.Camera());
		r.readRenderTargetPixels(to, 0, 0, N, N, px);
	} finally {
		r.setRenderTarget(was.rt), (r.autoClear = was.auto), to.dispose(), quad.geometry.dispose(), quad.material.dispose();
	}
	const got = nine(Float32Array.from(px, THREE.DataUtils.fromHalfFloat));
	if (!got.every(Number.isFinite) || !(got[0] + got[1] + got[2] > 0)) throw new Error("the sky's nine colors can't be read");
	kept.set(t, got), NINE.set(got);
}
