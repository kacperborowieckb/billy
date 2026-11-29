import { world } from "../art";

const artPixel = 4;
const artColumns = 120;
const artRows = 16;

const vertexSource = `#version 300 es
in vec2 corner;
void main() {
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D art;
uniform vec2 size;
uniform float cell;
uniform float time;
uniform float sunX;
uniform vec3 sky;
uniform vec3 glint;
out vec4 color;

float hash(vec2 point) {
  return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 grid = floor(vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / cell);
  float row = grid.y;
  float drift = floor(time * (2.0 + row * 0.35));
  float sway = floor(sin(row * 1.7 + time * 1.3) * 1.5);
  float column = mod(grid.x + drift + sway, ${artColumns}.0);
  vec3 water = texture(art, (vec2(column, row) + 0.5) / vec2(${artColumns}.0, ${artRows}.0)).rgb;
  float depth = row / ${artRows}.0;
  water = mix(water, sky, 0.22 * (1.0 - depth));
  float tick = floor(time * 5.0);
  float glintWidth = 3.5 - row * 0.15;
  float glintEdge = abs(grid.x - sunX + sin(row * 1.3 + time * 2.0) * 1.5);
  if (row > 1.0 && glintEdge < glintWidth && hash(grid + tick) > 0.55) {
    water = mix(water, glint, 0.85);
  }
  color = vec4(water, 1.0);
}`;

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type);
  if (!shader) {
    return null;
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
};

const program = (gl: WebGL2RenderingContext) => {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const linked = gl.createProgram();
  if (!(vertex && fragment && linked)) {
    return null;
  }
  gl.attachShader(linked, vertex);
  gl.attachShader(linked, fragment);
  gl.linkProgram(linked);
  return gl.getProgramParameter(linked, gl.LINK_STATUS) ? linked : null;
};

const loadArt = async () => {
  const image = new Image();
  image.src = world.water;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = artColumns;
  canvas.height = artRows;
  const context = canvas.getContext("2d");
  if (context) {
    context.imageSmoothingEnabled = false;
  }
  context?.drawImage(image, 0, 0, artColumns, artRows);
  return canvas;
};

const tokenColor = (element: HTMLElement, token: string) => {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) {
    return [1, 1, 1] as const;
  }
  probe.fillStyle = getComputedStyle(element).getPropertyValue(token).trim();
  probe.fillRect(0, 0, 1, 1);
  const [red = 255, green = 255, blue = 255] = probe.getImageData(
    0,
    0,
    1,
    1
  ).data;
  return [red / 255, green / 255, blue / 255] as const;
};

const brightestColour = (art: HTMLCanvasElement) => {
  const pixels =
    art.getContext("2d")?.getImageData(0, 0, art.width, art.height).data ??
    new Uint8ClampedArray();
  let best = [1, 1, 1] as [number, number, number];
  let bestLight = -1;
  for (let index = 0; index < pixels.length; index += 4) {
    const red = pixels[index] ?? 0;
    const green = pixels[index + 1] ?? 0;
    const blue = pixels[index + 2] ?? 0;
    const light = red + green + blue;
    if (light > bestLight) {
      bestLight = light;
      best = [red / 255, green / 255, blue / 255];
    }
  }
  return best;
};

export interface WaterInputs {
  sunX: () => number;
  sky: () => string;
}

export const startWater = async (
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  inputs: WaterInputs
) => {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  const linked = gl && program(gl);
  if (!(gl && linked)) {
    return null;
  }
  const art = await loadArt();
  const glint = brightestColour(art);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);

  gl.useProgram(linked);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );
  const corner = gl.getAttribLocation(linked, "corner");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(linked, name);
  const at = {
    cell: uniform("cell"),
    size: uniform("size"),
    glint: uniform("glint"),
    sky: uniform("sky"),
    sunX: uniform("sunX"),
    time: uniform("time"),
  };

  let running = false;
  let frame = 0;
  let sky = tokenColor(stage, inputs.sky());
  let skyName = inputs.sky();

  const fit = () => {
    const ratio = Math.round(window.devicePixelRatio) || 1;
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at.size, canvas.width, canvas.height);
    gl.uniform1f(
      at.cell,
      (artPixel * ratio * canvas.clientHeight) / (artRows * artPixel)
    );
  };

  let elapsed = 0;
  let last: number | undefined;

  const render = () => {
    if (skyName !== inputs.sky()) {
      skyName = inputs.sky();
      sky = tokenColor(stage, skyName);
    }
    const cellCss = canvas.clientHeight / artRows;
    gl.uniform1f(at.time, elapsed / 1000);
    gl.uniform1f(at.sunX, inputs.sunX() / cellCss);
    gl.uniform3f(at.sky, ...sky);
    gl.uniform3f(at.glint, ...glint);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const loop = (now: number) => {
    elapsed += now - (last ?? now);
    last = now;
    render();
    frame = running ? requestAnimationFrame(loop) : 0;
  };

  fit();
  render();
  new ResizeObserver(() => {
    fit();
    render();
  }).observe(canvas);
  stage.classList.add("has-water-gl");

  return {
    setRunning(next: boolean) {
      if (next === running) {
        return;
      }
      running = next;
      last = undefined;
      cancelAnimationFrame(frame);
      frame = running ? requestAnimationFrame(loop) : 0;
    },
  };
};
