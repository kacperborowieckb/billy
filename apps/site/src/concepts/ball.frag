#version 300 es
precision highp float;

in vec2 vPoint;
out vec4 outColor;

uniform sampler2D uPicture;
uniform float uShare;
uniform vec2 uTurn;
uniform float uEdge;
uniform vec3 uGlow;
uniform vec3 uShade;

void main() {
  vec2 p = vPoint * 2.0 - 1.0;
  float reach = length(p);
  float cover = smoothstep(1.0, 1.0 - uEdge, reach);
  float safe = min(reach, 0.9995);
  float depth = sqrt(1.0 - safe * safe);
  float bend = mix(0.8, asin(safe) / 1.5707963 / max(safe, 0.001), 0.85);
  vec2 seen = p * bend;
  vec2 uv = vec2(0.5 + seen.x * uShare * 0.5, 0.5 + seen.y * 0.5) + uTurn * vec2(1.0, 0.5);
  float split = smoothstep(0.82, 1.0, reach) * 0.006;
  vec3 color = vec3(
    texture(uPicture, uv + p * split).r,
    texture(uPicture, uv).g,
    texture(uPicture, uv - p * split).b
  );
  vec3 normal = vec3(p.x, p.y, depth);
  float rim = pow(1.0 - depth, 3.0);
  float under = smoothstep(-0.1, 1.0, dot(normal, normalize(vec3(0.35, 0.8, 0.1))));
  color = mix(color, uShade, under * 0.32);
  color = mix(color, uGlow, rim * 0.42 * (1.0 - under));
  float shine = smoothstep(0.2, 0.0, length((p - vec2(-0.46, -0.56)) * mat2(0.8, 0.6, -0.6, 0.8) * vec2(0.55, 1.5)));
  color = mix(color, uGlow, shine * 0.5);
  outColor = vec4(color * cover, cover);
}
