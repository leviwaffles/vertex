// The glass compositor's shaders. Each glass shape is one instanced quad; its numbers come from the
// shapes texture (packShape in shared/lens.ts). Positions are CSS px in the document, y down.
import { BLUR_STOPS, LENS, LIGHT, SATURATE } from '@shared/tokens'
import { SHAPE_TEXELS } from '@shared/lens'

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n))

export const SHAPE_VS = `#version 300 es
precision highp float;
uniform highp sampler2D uShapes;
uniform vec2 uCanvas;   // canvas size, CSS px
uniform float uTop;     // the canvas's top in the document
uniform float uScroll;
uniform vec3 uCursor;   // in the window; z: 1 while there is one
out vec2 vP;            // from the shape's center
out vec2 vWin;          // in the window
flat out vec4 sBox, sLens, sLook, sTint;
flat out vec4 sLight;   // the light from the shape's center, how much it's the cursor's, the glint
flat out vec4 sMotion;  // refraction, hover, boost, merge distance
flat out ivec4 sNext;   // shapes it flows together with (-1: none)
flat out int sSelf;
flat out vec3 sExtra;   // focus ring, dimming, toward the dark tone
void main() {
  vec4 t[${SHAPE_TEXELS}];
  for (int i = 0; i < ${SHAPE_TEXELS}; i++) t[i] = texelFetch(uShapes, ivec2(i, gl_InstanceID), 0);
  sBox = t[0]; sLens = t[1]; sLook = t[2]; sTint = t[3]; sMotion = t[4]; sNext = ivec4(t[5]); sSelf = gl_InstanceID; sExtra = t[6].xyz;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  // Room for the neck toward a neighbor.
  vP = corner * (sBox.zw + 1.0 + sMotion.w);
  vec2 doc = sBox.xy + vP;
  vWin = doc - vec2(0.0, uScroll);
  vec2 ndc = (doc - vec2(0.0, uTop)) / uCanvas * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  // Near the cursor the light turns from the top left toward it.
  vec2 toCursor = uCursor.xy + vec2(0.0, uScroll) - sBox.xy;
  float dist = length(max(abs(toCursor) - sBox.zw, 0.0));
  float on = uCursor.z * sLook.z;
  sLight = vec4(toCursor, on * (1.0 - smoothstep(0.0, ${f(LIGHT.far)}, dist)), on * (1.0 - smoothstep(0.0, ${f(LIGHT.near)}, dist)));
}`

export const SHAPE_FS = `#version 300 es
precision highp float;
uniform sampler2D uLevel[${BLUR_STOPS.length}];
uniform vec3 uWall;     // the wallpaper in the window: top, width, height
uniform vec3 uSurface, uText, uRing, uDimLight, uDimDark;
uniform float uDpr;
uniform highp sampler2D uShapes;
in vec2 vP, vWin;
flat in vec4 sBox, sLens, sLook, sTint, sLight, sMotion;
flat in ivec4 sNext;
flat in int sSelf;
flat in vec3 sExtra;
out vec4 outColor;

const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);

/** Distance to the rim of a rounded box (negative inside) and its direction outward. p from its center. */
vec3 box(vec2 p, vec2 size, float r) {
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 q = abs(p) - size + r;
  float d = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  vec2 g = (q.x > 0.0 && q.y > 0.0) ? normalize(q) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  return vec3(d, g * s);
}

/** Smooth union of two rims (as smin() in shared/lens.ts), with its direction. */
vec3 smin3(vec3 a, vec3 b, float k) {
  float h = clamp(0.5 + 0.5 * (b.x - a.x) / k, 0.0, 1.0);
  return vec3(mix(b.x, a.x, h) - k * h * (1.0 - h), normalize(mix(b.yz, a.yz, h) + 1e-5));
}

/** The rim of this shape, flowing into its neighbors. Discards what a neighbor is closer to (it draws that). */
vec3 rim(vec2 p) {
  vec3 own = box(p, sBox.zw, sLens.x);
  vec3 r = own;
  vec2 doc = sBox.xy + p;
  for (int i = 0; i < 4; i++) {
    int j = sNext[i];
    if (j < 0) break;
    vec4 b = texelFetch(uShapes, ivec2(0, j), 0);
    vec4 l = texelFetch(uShapes, ivec2(1, j), 0);
    vec3 other = box(doc - b.xy, b.zw, l.x);
    if (other.x < own.x || (other.x == own.x && j < sSelf)) discard;
    r = smin3(r, other, sMotion.w);
  }
  return r;
}

vec3 wall(vec2 win) {
  vec2 uv = vec2(win.x / uWall.y, (win.y - uWall.x) / uWall.z);
  int l = int(sLook.x + 0.5);
${BLUR_STOPS.map((_, i) => `  ${i ? 'else ' : ''}if (l == ${i}) return textureLod(uLevel[${i}], uv, 0.0).rgb;`).join('\n')}
  return vec3(0.0);
}

/** As bend() in shared/lens.ts. */
float bend(float u, float bevel, float depth) {
  float u4 = u * u * u * u;
  float slope = u * u * u / pow(max(0.001, 1.0 - u4), 0.75) * depth / bevel;
  float sin1 = slope / sqrt(1.0 + slope * slope);
  return tan(asin(sin1) - asin(sin1 / ${f(LENS.index)})) * depth * (1.0 + pow(max(0.0, 1.0 - u4), 0.25)) * 0.5;
}

void main() {
  vec3 r = rim(vP);
  float d = r.x;
  vec2 n = r.yz;
  float cover = clamp(0.5 - d * uDpr, 0.0, 1.0);
  float alpha = cover * sLens.w;
  if (alpha <= 0.0) discard;
  float u = 1.0 - clamp(-d / sLens.y, 0.0, 1.0);

  // Lens: the edge shows what lies further in.
  float off = sLens.z > 0.0 ? bend(u, sLens.y, sLens.z * (1.0 + sMotion.z)) : 0.0;
  // And the whole surface is a shallow dome: it magnifies what's behind it, most halfway to each edge and
  // easing to nothing at the center, so the wallpaper visibly warps across the glass, not only at the rim.
  vec2 q = clamp(vP / max(sBox.zw, vec2(1.0)), -1.0, 1.0);
  vec2 dome = vec2(q.x * (1.0 - q.y * q.y), q.y * (1.0 - q.x * q.x)) * min(sBox.z, sBox.w) * ${f(LENS.dome)} * sMotion.x * (1.0 + sMotion.z) * step(0.001, sLens.z);
  vec2 at = vWin - dome;
  vec3 c;
  if (sLook.y > 0.5 && (off > 0.1 || length(dome) > 0.5)) {
    float k = ${f(LENS.split / 100)} * max(u, 0.5 * length(q));
    c = vec3(wall(at - n * off * (1.0 - k) - dome * k).r, wall(at - n * off).g, wall(at - n * off * (1.0 + k) + dome * k).b);
  } else c = wall(at - n * off);

  // Richer colors, a thin veil of the theme's surface (thinnest at the rim, where the lens is), the tint.
  // Gentler than the CSS glass's: there, the frost had already taken some color away.
  c = max(mix(vec3(dot(c, LUM)), c, ${f(1 + (SATURATE - 1) / SATURATE)}), 0.0);
  c = mix(c, uSurface, sLook.w * (1.0 - 0.618 * u * step(0.001, sLens.z)));
  float l = dot(c, LUM);
  // Mixing in a flat color takes contrast away; the brightness keeps its own.
  c = mix(c, sTint.rgb, sTint.a) + sTint.a * (l - 0.5);

  // Under busy wallpaper: a layer of the text scheme's background, so the text reads at 4.5:1.
  c = mix(c, sExtra.z > 0.5 ? uDimDark : uDimLight, sExtra.y);

  // The light: from the top left, or the cursor.
  vec2 away = normalize(vec2(-1.0, -1.618));
  vec2 toCursor = sLight.xy - vP;
  vec2 dir = normalize(mix(away, toCursor / max(1.0, length(toCursor)), sLight.z) + 1e-4);
  float facing = dot(n, dir);
  float lens = 0.34 + 0.66 * sMotion.x;
  // A faint shade inside the rim away from the light.
  c *= 1.0 - 0.21 * lens * u * u * smoothstep(0.0, 1.0, -facing);
  // A soft, broad glint on the surface under the cursor.
  float g = length(toCursor) / ${f(LIGHT.glint)};
  c += 0.21 * sLight.w * exp(-3.0 * g * g) * (1.0 - 0.5 * l);
  // A hairline that separates it from a bright wallpaper, then the rim light: sharp, and a glow behind it.
  float line = smoothstep(-1.5, -0.5, d);
  c = mix(c, uText, 0.08 * line);
  float bright = 0.13 + 0.87 * pow(max(facing, 0.0), 2.0) + 0.34 * pow(max(-facing, 0.0), 3.0);
  float fresnel = pow(u, 8.0);
  c += (1.0 - c) * lens * bright * (0.8 + 0.2 * sLight.w + 0.34 * sMotion.y) * max(line, 0.34 * fresnel);
  // The keyboard focus ring: 2px of Accent 1 just inside the rim.
  c = mix(c, uRing, sExtra.x * smoothstep(-3.5, -2.5, d) * (1.0 - smoothstep(-1.0, 0.0, d)));
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0) * alpha;
}`

/** A triangle over the whole target. */
export const FULL_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`

/** One direction of a Gaussian blur. */
export const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uFrom;
uniform vec2 uStep;     // one target px in this direction
uniform float uSigma, uLod;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 sum = vec3(0.0);
  float w = 0.0;
  for (int i = -6; i <= 6; i++) {
    float k = exp(-0.5 * float(i * i) / (uSigma * uSigma));
    sum += k * textureLod(uFrom, vUv + uStep * float(i), uLod).rgb;
    w += k;
  }
  outColor = vec4(sum / w, 1.0);
}`
