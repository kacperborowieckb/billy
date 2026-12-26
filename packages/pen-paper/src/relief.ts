import {
  paperShader,
  toothShader,
  toothTile,
  wavesShader,
  wholeScreen,
} from "./shader";

type Gl = WebGL2RenderingContext;

export interface Size {
  width: number;
  height: number;
}

const slots = { waveMap: 0, toothMap: 1 } as const;
const waveDetail = 0.25;

const compiled = (gl: Gl, kind: number, source: string) => {
  const shader = gl.createShader(kind) as WebGLShader;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`The paper has a fault: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
};

const programOf = (gl: Gl, source: string) => {
  const program = gl.createProgram();
  gl.attachShader(program, compiled(gl, gl.VERTEX_SHADER, wholeScreen));
  gl.attachShader(program, compiled(gl, gl.FRAGMENT_SHADER, source));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`The paper has a fault: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
};

const textureIn = (gl: Gl, slot: number, edge: number) => {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + slot);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return texture;
};

interface ReliefMap extends Size {
  shader: string;
  slot: number;
  format: number;
  edge: number;
  detail: number;
}

const pressMap = (
  gl: Gl,
  { shader, slot, format, edge, detail, ...size }: ReliefMap
) => {
  const width = Math.ceil(size.width * detail);
  const height = Math.ceil(size.height * detail);
  const levels = Math.floor(Math.log2(Math.max(width, height))) + 1;
  const program = programOf(gl, shader);
  const texture = textureIn(gl, slot, edge);
  gl.texStorage2D(gl.TEXTURE_2D, levels, format, width, height);
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0
  );
  gl.useProgram(program);
  gl.uniform2f(gl.getUniformLocation(program, "pixels"), width, height);
  gl.uniform2f(gl.getUniformLocation(program, "size"), size.width, size.height);
  gl.viewport(0, 0, width, height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(frame);
  gl.deleteProgram(program);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR
  );
};

const canHoldWaves = (gl: Gl) =>
  gl.getExtension("EXT_color_buffer_float") ??
  gl.getExtension("EXT_color_buffer_half_float");

const channelsOf = (color: string) =>
  [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255);

export class ReliefPaper {
  readonly gl: Gl;
  private readonly program: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();
  private nextSlot = Object.keys(slots).length;

  constructor(
    canvas: HTMLCanvasElement,
    { scene, size, color }: { scene: string; size: Size; color: string }
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
    });
    if (!(gl && canHoldWaves(gl))) {
      throw new Error("The paper needs WebGL 2 with float textures.");
    }
    this.gl = gl;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    pressMap(gl, {
      ...size,
      shader: wavesShader,
      slot: slots.waveMap,
      format: gl.RGBA16F,
      edge: gl.CLAMP_TO_EDGE,
      detail: waveDetail,
    });
    pressMap(gl, {
      width: toothTile,
      height: toothTile,
      shader: toothShader,
      slot: slots.toothMap,
      format: gl.RGBA8,
      edge: gl.REPEAT,
      detail: 1,
    });
    this.program = programOf(gl, paperShader(scene));
    gl.useProgram(this.program);
    gl.viewport(0, 0, canvas.width, canvas.height);
    for (const [name, slot] of Object.entries(slots)) {
      gl.uniform1i(this.place(name), slot);
    }
    this.set("waveSize", size.width, size.height);
    this.setColor("paper", color);
  }

  setColor(name: string, color: string) {
    this.set(name, ...channelsOf(color));
  }

  set(name: string, ...values: readonly number[]) {
    const { gl } = this;
    const place = this.place(name);
    const [first, second, third, fourth] = values;
    if (values.length === 1) {
      gl.uniform1f(place, first);
    } else if (values.length === 2) {
      gl.uniform2f(place, first, second);
    } else if (values.length === 3) {
      gl.uniform3f(place, first, second, third);
    } else {
      gl.uniform4f(place, first, second, third, fourth);
    }
  }

  layer(name: string) {
    const { gl } = this;
    const slot = this.nextSlot;
    this.nextSlot += 1;
    textureIn(gl, slot, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.place(name), slot);
    return (picture: HTMLCanvasElement) => {
      gl.activeTexture(gl.TEXTURE0 + slot);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        picture
      );
    };
  }

  draw() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  release() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private place(name: string) {
    if (!this.places.has(name)) {
      this.places.set(name, this.gl.getUniformLocation(this.program, name));
    }
    return this.places.get(name) ?? null;
  }
}
