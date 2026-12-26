export const sheetFromAbove = `
uniform sampler2D sheet;
uniform vec2 pixels;
uniform vec2 view;
uniform vec3 camera;
uniform float time;

const float eyeHeight = 1500.0;
const vec2 eyeLean = vec2(0.08, 0.28);
const float lightDrift = 5.0;
const float lightBend = 2.6;
const vec3 shade = vec3(0.885, 0.888, 0.902);

vec3 inkAt(vec2 at) {
  return texture(sheet, ((at - camera.xy) * camera.z + view * 0.5) / view).rgb;
}

float isPaper(vec2 at) {
  vec2 inside = min(at, waveSize - at);
  return smoothstep(-0.5, 0.5, min(inside.x, inside.y));
}

void main() {
  vec2 spot = vec2(gl_FragCoord.x, pixels.y - gl_FragCoord.y) / pixels;
  vec2 at = (spot - 0.5) * view / camera.z + camera.xy;
  vec4 waves = wavesAt(at);
  vec2 below = at - waves.x * ((at - camera.xy) / eyeHeight + eyeLean);
  float covered = isPaper(below);
  vec3 drawn = covered > 0.0 ? inkedPaper(below, waves) : vec3(0.0);
  if (covered < 1.0) {
    drawn = mix(inkAt(at), drawn, covered);
  }
  vec2 lightAt = at + towardLight * waves.x * lightBend * covered;
  float lit = windowLight(lightAt - vec2(time * lightDrift, 0.0));
  color = vec4(drawn * mix(shade, vec3(1.0), lit), 1.0);
}`;
