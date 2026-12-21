import vertexSource from "../landscape/landscape.vert?raw";
import fragmentSource from "./ball.frag?raw";

const compile = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  [kind, source]: readonly [number, string]
) => {
  const shader = gl.createShader(kind);
  if (shader) {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
};

const colorOf = (token: string) => {
  const probe = document.createElement("i");
  probe.style.color = `var(${token})`;
  document.body.append(probe);
  const channels = getComputedStyle(probe).color.match(/[\d.]+/gu) ?? [];
  probe.remove();
  return channels.slice(0, 3).map((channel) => Number(channel) / 255);
};

export const createBall = (
  canvas: HTMLCanvasElement,
  picture: HTMLCanvasElement
) => {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true });
  if (!gl) {
    return;
  }
  const program = gl.createProgram();
  const vertex = vertexSource
    .replaceAll("attribute", "in")
    .replaceAll("varying", "out");
  compile(gl, program, [gl.VERTEX_SHADER, `#version 300 es\n${vertex}`]);
  compile(gl, program, [gl.FRAGMENT_SHADER, fragmentSource]);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    return;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
    gl.STATIC_DRAW
  );
  const corner = gl.getAttribLocation(program, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ] as const) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }
  const at = (name: string) => gl.getUniformLocation(program, name);
  const turnAt = at("uTurn");
  gl.uniform3fv(at("uGlow"), colorOf("--color-surface"));
  gl.uniform3fv(at("uShade"), colorOf("--color-forest-ink"));

  new ResizeObserver(() => {
    const ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(at("uEdge"), 3 / canvas.width);
    gl.uniform1f(
      at("uShare"),
      canvas.clientWidth / Math.max(1, picture.clientWidth)
    );
  }).observe(canvas);

  return (turnX: number, turnY: number) => {
    if (picture.width < 2) {
      return;
    }
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      picture
    );
    gl.uniform2f(turnAt, turnX, turnY);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
};
