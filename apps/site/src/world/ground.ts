import vertexSource from "../landscape/landscape.vert?raw";
import fragmentSource from "./ground.frag?raw";

const stripSource = "/world.webp";
const stripAbove = 448;
const maxPixelRatio = 2;

export interface GroundView {
  center: readonly [x: number, y: number];
  radius: number;
  turn: number;
  tint: readonly [red: number, green: number, blue: number];
  glow: number;
  lift: number;
}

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

const fitTo = (image: HTMLImageElement, limit: number) => {
  if (image.naturalWidth <= limit) {
    return image;
  }
  const canvas = document.createElement("canvas");
  canvas.width = limit;
  canvas.height = Math.round(
    (image.naturalHeight * limit) / image.naturalWidth
  );
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
};

export const createGround = async (canvas: HTMLCanvasElement) => {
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

  const image = new Image();
  image.src = stripSource;
  await image.decode();
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    fitTo(image, gl.getParameter(gl.MAX_TEXTURE_SIZE))
  );
  gl.generateMipmap(gl.TEXTURE_2D);
  for (const [name, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.REPEAT],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ] as const) {
    gl.texParameteri(gl.TEXTURE_2D, name, value);
  }

  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!places.has(name)) {
      places.set(name, gl.getUniformLocation(program, name));
    }
    return places.get(name) ?? null;
  };
  gl.uniform2f(at("uStripSize"), image.naturalWidth, image.naturalHeight);
  gl.uniform1f(at("uAbove"), stripAbove);

  return ({ center, radius, turn, tint, glow, lift }: GroundView) => {
    const ratio = Math.min(window.devicePixelRatio, maxPixelRatio);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    gl.uniform2f(at("uSize"), canvas.clientWidth, canvas.clientHeight);
    gl.uniform1f(at("uPixelRatio"), ratio);
    gl.uniform2f(at("uCenter"), ...center);
    gl.uniform1f(at("uRadius"), radius);
    gl.uniform1f(at("uTurn"), turn);
    gl.uniform3f(at("uTint"), ...tint);
    gl.uniform1f(at("uGlow"), glow);
    gl.uniform1f(at("uLift"), lift);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
};
