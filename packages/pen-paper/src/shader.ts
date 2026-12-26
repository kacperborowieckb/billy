export const wholeScreen = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const swells = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 pixels;
uniform vec2 size;
out vec4 relief;

const int endless = 0;
const int farAway = 65536;

uvec2 scrambled(uvec2 value) {
  value = value * 1664525u + 1013904223u;
  value.x += value.y * 1664525u;
  value.y += value.x * 1664525u;
  value ^= value >> 16u;
  value.x += value.y * 1664525u;
  value.y += value.x * 1664525u;
  return value ^ (value >> 16u);
}

vec2 leanAt(ivec2 cell, int period) {
  ivec2 repeated = period == endless ? cell : (cell + period) % period;
  return vec2(scrambled(uvec2(repeated + farAway))) / 2147483648.0 - 1.0;
}

vec3 swell(vec2 at, int period) {
  ivec2 cell = ivec2(floor(at));
  vec2 f = at - floor(at);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 a = leanAt(cell, period);
  vec2 b = leanAt(cell + ivec2(1, 0), period);
  vec2 c = leanAt(cell + ivec2(0, 1), period);
  vec2 d = leanAt(cell + ivec2(1, 1), period);
  float ha = dot(a, f);
  float hb = dot(b, f - vec2(1.0, 0.0));
  float hc = dot(c, f - vec2(0.0, 1.0));
  float hd = dot(d, f - vec2(1.0, 1.0));
  float twist = ha - hb - hc + hd;
  float height = ha + u.x * (hb - ha) + u.y * (hc - ha) + u.x * u.y * twist;
  vec2 slope = a + u.x * (b - a) + u.y * (c - a) + u.x * u.y * (a - b - c + d)
    + du * (u.yx * twist + vec2(hb, hc) - ha);
  return vec3(height, slope);
}
`;

export const wavesShader = `${swells}
vec3 wave(vec2 at, float width, float height, float turn) {
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec3 rise = swell(spin * at / width, endless);
  return vec3(rise.x, rise.yz * spin / width) * height;
}

void main() {
  vec2 at = gl_FragCoord.xy / pixels * size;
  vec3 waves = wave(at, 560.0, 46.0, 0.5)
    + wave(at + 300.0, 270.0, 15.0, 1.4)
    + wave(at + 700.0, 120.0, 3.4, 2.3);
  float pressure = swell(at / 64.0, endless).x;
  relief = vec4(waves, pressure);
}`;

export const toothTile = 960;

export const toothShader = `${swells}
vec3 bumps(vec2 at, int count, float height) {
  float width = size.x / float(count);
  vec3 bump = swell(at / width, count);
  return vec3(bump.x, bump.yz / width) * height;
}

void main() {
  vec2 at = gl_FragCoord.xy / pixels * size;
  vec3 tooth = bumps(at, 64, 3.2) + bumps(at, 128, 1.7) + bumps(at, 228, 0.8);
  relief = vec4(tooth.x / 8.0, tooth.yz / 2.0, 0.0) + 0.5;
}`;

export const paperShader = (scene: string) => `#version 300 es
precision highp float;

uniform sampler2D waveMap;
uniform sampler2D toothMap;
uniform vec2 waveSize;
uniform vec3 paper;

out vec4 color;

const vec2 towardLight = vec2(-0.62, -0.78);
const vec3 lightTint = vec3(1.1, 1.0, 0.84);
const float waveLight = 0.52;
const float toothLight = 0.055;
const float pressLight = 0.06;
const float paperTone = 0.965;

const float roughEdge = 1.9;
const float skippedByPen = 0.54;
const float skippedByPress = 0.16;

const vec2 pane = vec2(760.0, 940.0);
const float frameGap = 92.0;
const float paneSlant = -0.34;
const float paneSoftness = 74.0;

vec3 inkAt(vec2 at);

vec4 wavesAt(vec2 at) {
  return texture(waveMap, at / waveSize);
}

vec3 toothAt(vec2 at) {
  vec3 packed = texture(toothMap, at / ${toothTile.toFixed(1)}).xyz - 0.5;
  return vec3(packed.x * 8.0, packed.yz * 2.0);
}

float windowLight(vec2 at) {
  vec2 inWindow = vec2(at.x - paneSlant * at.y + 90.0, at.y + 210.0);
  vec2 cell = pane + frameGap;
  vec2 fromMiddle = abs(mod(inWindow, cell) - pane * 0.5);
  fromMiddle = min(fromMiddle, cell - fromMiddle);
  vec2 lit = smoothstep(vec2(paneSoftness), vec2(-paneSoftness), fromMiddle - pane * 0.5);
  return lit.x * lit.y;
}

float skippedBy(vec3 ink) {
  float tint = max(ink.r, max(ink.g, ink.b)) - min(ink.r, min(ink.g, ink.b));
  return mix(skippedByPress, skippedByPen, smoothstep(0.08, 0.3, tint));
}

vec3 inkedPaper(vec2 at, vec4 waves) {
  vec3 tooth = toothAt(at);
  vec2 inked = at - tooth.yz * roughEdge;
  vec3 ink = inkAt(inked);
  float skipped = smoothstep(0.35, 1.5, tooth.x - waves.w * 1.3) * skippedBy(ink);
  float press = dot(ink - inkAt(inked + towardLight * 2.4), vec3(1.0 / 3.0));
  float light = dot(waves.yz, towardLight) * waveLight
    + dot(tooth.yz, towardLight) * toothLight
    + press * pressLight;
  return mix(ink, paper, skipped) * paperTone * (1.0 + light * lightTint);
}
${scene}`;
