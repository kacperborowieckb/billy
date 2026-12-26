export const pageOnScreen = `
uniform sampler2D figure;
uniform vec4 figurePlace;
uniform vec2 foot;
uniform float screenHeight;
uniform float pixelsPerUnit;

const vec2 eyeLean = vec2(0.08, 0.28);
const vec3 shade = vec3(0.964, 0.966, 0.973);
const float calm = 1.9;
const float slope = 0.6;

vec3 inkAt(vec2 at) {
  vec2 share = (at - figurePlace.xy) / figurePlace.zw;
  vec2 inside = step(vec2(0.0), share) * step(share, vec2(1.0));
  vec4 drawn = texture(figure, share) * inside.x * inside.y;
  return paper * (1.0 - drawn.a) + drawn.rgb;
}

void main() {
  vec2 spot = vec2(gl_FragCoord.x, screenHeight - gl_FragCoord.y);
  vec2 at = spot / pixelsPerUnit;
  vec4 waves = wavesAt(at / calm) * vec4(1.0, slope, slope, 1.0);
  float riseFromFoot = waves.x - wavesAt(foot / calm).x;
  vec3 drawn = inkedPaper(at - riseFromFoot * eyeLean, waves);
  float lit = windowLight(at / calm + towardLight * waves.x * 2.6);
  color = vec4(drawn * mix(shade, vec3(1.0), lit), 1.0);
}`;
