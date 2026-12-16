precision highp float;

varying vec2 vPoint;

uniform sampler2D uPaint;
uniform sampler2D uMap;
uniform sampler2D uNextPaint;
uniform sampler2D uNextMap;
uniform vec4 uCover;
uniform vec4 uNextCover;
uniform vec2 uSize;
uniform float uTime;
uniform float uWipe;
uniform float uMist;
uniform float uNight;
uniform vec3 uSun;
uniform vec3 uLantern;
uniform vec3 uChimney;
uniform vec3 uRipples[8];
uniform vec3 uGlintColor;
uniform vec3 uMistColor;
uniform vec3 uSunColor;
uniform float uDusk;
uniform vec3 uEmberColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x),
    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float cloudy(vec2 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15;
}

vec4 ripplesAt(vec2 pixel) {
  vec2 push = vec2(0.0);
  float crest = 0.0;
  for (int index = 0; index < 8; index++) {
    vec3 ripple = uRipples[index];
    if (ripple.z < 0.0) {
      continue;
    }
    vec2 away = (pixel - ripple.xy) * vec2(1.0, 2.8);
    float reach = length(away);
    float front = (reach - ripple.z * 130.0) / 16.0;
    float fade = exp(-ripple.z * 2.1) * smoothstep(0.0, 0.12, ripple.z);
    float ring = (exp(-front * front) + 0.5 * exp(-(front + 2.6) * (front + 2.6))) * fade;
    push += away / max(reach, 1.0) * ring;
    crest += ring;
  }
  return vec4(push, crest, 0.0);
}

float smokeAt(vec2 uv) {
  float rise = (uChimney.y - uv.y) / 0.2;
  if (uChimney.z <= 0.0 || rise < 0.0 || rise > 1.0) {
    return 0.0;
  }
  float drift = rise * rise * 0.05 + sin(rise * 9.0 - uTime * 0.9) * 0.006 * rise;
  float width = 0.003 + rise * 0.02;
  float across = (uv.x - uChimney.x - drift) / width;
  float puffs = cloudy(vec2(uv.x * 60.0, uv.y * 34.0 + uTime * 1.1));
  return exp(-across * across) * smoothstep(0.25, 0.75, puffs) * (1.0 - rise) * smoothstep(0.0, 0.06, rise) * uChimney.z;
}

vec3 starsAt(vec2 pixel) {
  vec2 cell = floor(pixel / 64.0);
  vec2 inside = fract(pixel / 64.0) - 0.5;
  float seed = hash(cell + 11.0);
  vec2 place = (vec2(hash(cell + 3.0), hash(cell + 5.0)) - 0.5) * 0.8;
  float spark = smoothstep(0.026, 0.0, length(inside - place)) * step(0.72, seed);
  float twinkle = 0.45 + 0.55 * sin(uTime * (0.6 + seed) + seed * 40.0);
  return uGlintColor * spark * twinkle * 0.75;
}

vec3 firefliesAt(vec2 pixel) {
  vec2 cell = floor(pixel / 150.0);
  float seed = hash(cell + 21.0);
  vec2 wander = vec2(sin(uTime * 0.5 + seed * 30.0), cos(uTime * 0.37 + seed * 50.0)) * 0.26;
  float reach = length(fract(pixel / 150.0) - 0.5 - wander) * 150.0;
  float blink = smoothstep(0.2, 1.0, sin(uTime * 1.1 + seed * 60.0));
  return uEmberColor * step(0.5, seed) * blink * (smoothstep(2.4, 0.4, reach) + exp(-reach / 9.0) * 0.4);
}

vec3 paintedAt(sampler2D paint, sampler2D map, vec4 cover, vec2 point, vec4 ripples) {
  vec2 pixel = point * uSize;
  vec2 uv = cover.xy + point * cover.zw;
  vec3 ground = texture2D(map, uv).rgb;
  float water = ground.r;
  float sway = ground.g;
  float sky = 1.0 - smoothstep(0.06, 0.14, ground.b);
  float near = smoothstep(0.4, 1.0, uv.y);

  float swell = noise(vec2(uv.x * 22.0 + uTime * 0.16, uv.y * 120.0 - uTime * 1.1)) - 0.5;
  swell += 0.5 * (noise(vec2(uv.x * 47.0 - uTime * 0.3, uv.y * 230.0 + uTime * 0.8)) - 0.5);
  uv.x += water * swell * mix(0.003, 0.011, near);
  uv.y += water * swell * 0.0025;
  uv += water * ripples.xy * cover.zw / uSize * vec2(9.0, 5.0);

  float gust = sin(uTime * 0.9 + uv.x * 9.0) * 0.6 + sin(uTime * 1.7 + uv.x * 21.0 + uv.y * 6.0) * 0.4;
  uv.x += sway * gust * 0.0032;
  uv.x += sky * smoothstep(0.34, 0.2, uv.y) * sin(uTime * 0.11 + uv.y * 7.0) * 0.006;

  vec3 color = texture2D(paint, uv).rgb;
  float light = dot(color, vec3(0.3, 0.55, 0.15));
  float sparkle = noise(vec2(uv.x * 46.0, uv.y * 150.0 - uTime * 1.7));
  color += water * (sparkle - 0.42) * smoothstep(0.7, 0.88, light) * 0.4 * (1.0 - uNight * 0.5);
  color += water * swell * 0.035 * (1.0 - uNight * 0.6);
  color *= 1.0 + sway * 0.26 * (noise(vec2(uv.x * 3.2 - uTime * 0.42, uv.y * 4.0)) - 0.5);
  color += water * ripples.z * uGlintColor * mix(0.3, 0.16, uNight);

  if (uSun.z > 0.0) {
    vec3 sunlight = mix(uSunColor, uEmberColor, uDusk);
    float reach = length(pixel - uSun.xy);
    float disc = smoothstep(uSun.z, uSun.z - 1.5, reach);
    color = mix(color, sunlight, sky * (disc * 0.96 + (1.0 - disc) * 0.5 * exp(-(reach - uSun.z) / (uSun.z * 1.7))));
    float lane = abs(pixel.x - uSun.x) / (uSun.z * (0.7 + near * 2.2));
    float glitter = smoothstep(0.56, 0.74, noise(vec2(pixel.x * 0.018, uv.y * 130.0 - uTime * 1.6)));
    color = mix(color, sunlight, water * smoothstep(1.0, 0.2, lane) * glitter * 0.7);
  }

  color = mix(color, uMistColor, smokeAt(uv) * mix(0.62, 0.2, uNight));

  if (uNight > 0.0) {
    float ember = smoothstep(0.22, 0.5, color.r - color.b);
    color *= 1.0 + ember * 0.3 * (noise(vec2(uTime * 3.0, 4.0)) - 0.5);
    color += sky * starsAt(pixel);
    color += (1.0 - sky) * firefliesAt(pixel);
    float glow = exp(-dot(pixel - uLantern.xy, pixel - uLantern.xy) / 62000.0) * uLantern.z;
    color += (color * 1.9 * (1.0 - ember) + 0.022) * glow * mix(uGlintColor, uEmberColor, 0.6);
  }
  return color;
}

void main() {
  vec2 point = vPoint;
  vec4 ripples = ripplesAt(point * uSize);
  vec3 color;

  if (uWipe <= 0.0) {
    color = paintedAt(uPaint, uMap, uCover, point, ripples);
  } else {
    float line = mix(1.12, -0.12, uWipe);
    line += sin(point.x * 6.0 + uTime * 0.8) * 0.018 + (noise(vec2(point.x * 5.0, uTime * 0.45)) - 0.5) * 0.07;
    float below = point.y - line;
    float bend = exp(-abs(below) * 20.0);
    point.x += bend * sin(point.y * 70.0 - uTime * 3.0) * 0.012;
    point.y -= bend * 0.035 * sign(below);
    color = below > 0.0
      ? paintedAt(uNextPaint, uNextMap, uNextCover, point, ripples)
      : paintedAt(uPaint, uMap, uCover, point, ripples);
    float crest = exp(-abs(below) * uSize.y / 2.2) + 0.35 * exp(-abs(below - 0.014) * uSize.y / 1.6);
    color = mix(color, uGlintColor, min(crest, 1.0) * 0.8);
  }

  if (uMist > 0.0) {
    float veil = cloudy(vec2(point.x * 3.0 - uTime * 0.12, point.y * 4.5 + uTime * 0.05));
    float low = 1.0 - abs(point.y - 0.62) * 0.9;
    color = mix(color, uMistColor, smoothstep(0.0, 0.5, uMist * 1.5 - veil + (low - 0.6) * 0.35 * uMist));
  }
  gl_FragColor = vec4(color, 1.0);
}
