attribute vec2 corner;
varying vec2 vPoint;

void main() {
  vPoint = vec2(corner.x, 1.0 - corner.y);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
