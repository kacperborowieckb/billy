#version 300 es
precision highp float;

in vec2 vPoint;
out vec4 outColor;

uniform sampler2D uStrip;
uniform vec2 uStripSize;
uniform float uAbove;
uniform vec2 uSize;
uniform float uPixelRatio;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uTurn;
uniform vec3 uTint;
uniform float uGlow;
uniform float uLift;

const float TAU = 6.2831853;
const vec3 LAMP = vec3(1.0, 0.784, 0.38);

const float MEADOW_TOP = 776.0;
const float MEADOW_DEPTH = 104.0;
const float MEADOW_BLUR = 5.0;

vec3 meadow(float along, float reach, float scale, float detail) {
  float angle = along * TAU;
  vec2 grass = vec2(sin(angle), -cos(angle)) * reach / scale;
  float fold = abs(mod(grass.y, 2.0 * MEADOW_DEPTH) - MEADOW_DEPTH);
  vec2 blade = vec2(grass.x, MEADOW_TOP + fold) / uStripSize;
  vec2 season = vec2(along, (MEADOW_TOP + 0.5 * MEADOW_DEPTH) / uStripSize.y);
  vec3 stroke = textureLod(uStrip, blade, detail).rgb - textureLod(uStrip, blade, max(detail, MEADOW_BLUR)).rgb;
  return textureLod(uStrip, season, max(detail, MEADOW_BLUR)).rgb + stroke;
}

void main() {
  vec2 point = vPoint * uSize;
  vec2 spoke = point - uCenter;
  float reach = length(spoke);
  float along = atan(spoke.x, -spoke.y) / TAU + uTurn;
  float scale = uRadius * TAU / uStripSize.x;
  float rise = (reach - uRadius) / scale;
  rise /= rise > 0.0 ? uLift : 1.0;
  float row = clamp((uAbove - rise) / uStripSize.y, 0.0, 0.985);
  float squeeze = uRadius / max(reach, 1.0);
  float detail = log2(max(1.0, max(1.0, squeeze) / (scale * uPixelRatio)));
  float sunk = clamp((uRadius - reach) / uRadius, 0.0, 1.0);
  float deep = smoothstep(0.1, 0.28, sunk);
  float sharp = log2(max(1.0, 1.0 / (scale * uPixelRatio)));
  vec4 paint = textureLod(uStrip, vec2(along, row), detail);
  paint = mix(paint, vec4(meadow(along, reach, scale, sharp), 1.0), deep);
  if (rise > uAbove) {
    paint = vec4(0.0);
  }
  float lamp = 1.0 - smoothstep(0.1, 0.24, distance(paint.rgb / max(paint.a, 0.01), LAMP));
  lamp *= step(0.0, rise);
  vec3 color = paint.rgb;
  float side = spoke.x / uRadius;
  float round_ = smoothstep(0.0, 1.0, sunk) * 0.34 + smoothstep(0.35, 1.0, abs(side)) * 0.16;
  color *= 1.0 - round_;
  color *= mix(uTint, vec3(1.0), lamp * uGlow);
  color *= 1.0 + lamp * uGlow * 0.12;
  outColor = vec4(min(color, paint.aaa), paint.a);
}
