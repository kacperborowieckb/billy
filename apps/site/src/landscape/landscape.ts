import { cancelFrame, frame, motionValue } from "motion";

import fragmentSource from "./landscape.frag?raw";
import vertexSource from "./landscape.vert?raw";
import type { Painting } from "./paintings";

const rippleSlots = 8;
const rippleSeconds = 2.4;
const maxPixelRatio = 1.5;
const overscan = 1.04;
const noRipple = -1;

interface Ripple {
  x: number;
  y: number;
  born: number;
}

interface LoadedPainting {
  painting: Painting;
  paint: WebGLTexture;
  map: WebGLTexture;
  aspect: number;
}

const loadImage = async (source: string) => {
  const image = new Image();
  image.src = source;
  await image.decode();
  return image;
};

const compile = (gl: WebGL2RenderingContext, type: number, source: string) => {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("WebGL gave no shader");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "Shader did not compile");
  }
  return shader;
};

const createProgram = (gl: WebGL2RenderingContext) => {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? "Program did not link");
  }
  return program;
};

const createTexture = (gl: WebGL2RenderingContext, image: HTMLImageElement) => {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  return texture;
};

const tokenColor = (host: HTMLElement, token: string) => {
  const probe = document.createElement("i");
  probe.style.color = `var(${token})`;
  host.append(probe);
  const channels = getComputedStyle(probe).color.match(/[\d.]+/gu) ?? [];
  probe.remove();
  return channels.slice(0, 3).map((channel) => Number(channel) / 255);
};

const coverOf = (
  { painting, aspect }: LoadedPainting,
  width: number,
  height: number
) => {
  const box = width / height;
  const zoom = overscan * (painting.zoom ?? 1);
  const spanX = Math.min(1, box / aspect) / zoom;
  const spanY = Math.min(1, aspect / box) / zoom;
  const [focusX, focusY] = (box < 1 && painting.narrowFocus) || painting.focus;
  return [(1 - spanX) * focusX, (1 - spanY) * focusY, spanX, spanY] as const;
};

export interface LandscapeOptions {
  paintings: readonly Painting[];
  isNight?: boolean;
}

export const createLandscape = async (
  canvas: HTMLCanvasElement,
  { paintings, isNight = false }: LandscapeOptions
) => {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  const host = canvas.parentElement;
  if (!(gl && host)) {
    return;
  }
  const program = createProgram(gl);
  const loaded = await Promise.all(
    paintings.map(async (painting): Promise<LoadedPainting> => {
      const [paint, map] = await Promise.all([
        loadImage(`/${painting.name}.webp`),
        loadImage(`/maps/${painting.name}.webp`),
      ]);
      return {
        painting,
        paint: createTexture(gl, paint),
        map: createTexture(gl, map),
        aspect: paint.naturalWidth / paint.naturalHeight,
      };
    })
  );

  const locations = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!locations.has(name)) {
      locations.set(name, gl.getUniformLocation(program, name));
    }
    return locations.get(name) ?? null;
  };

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
  for (const [unit, name] of [
    "uPaint",
    "uMap",
    "uNextPaint",
    "uNextMap",
  ].entries()) {
    gl.uniform1i(uniform(name), unit);
  }
  for (const [name, token] of [
    ["uGlintColor", "--color-on-night"],
    ["uMistColor", "--color-surface"],
    ["uSunColor", "--color-dawn"],
    ["uEmberColor", "--color-dawn-low"],
  ] as const) {
    gl.uniform3fv(uniform(name), tokenColor(host, token));
  }
  gl.uniform1f(uniform("uNight"), isNight ? 1 : 0);

  const position = motionValue(0);
  const mist = motionValue(0);
  const sunX = motionValue(0);
  const sunY = motionValue(0);
  const sunRadius = motionValue(0);
  const dusk = motionValue(0);
  const lanternX = motionValue(0);
  const lanternY = motionValue(0);
  const lanternGlow = motionValue(0);

  let width = 1;
  let height = 1;
  let ripples: Ripple[] = [];
  let seconds = 0;
  let isRunning = false;
  let route: readonly number[] = loaded.map((_, index) => index);

  const bind = (unit: number, texture: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  };

  const draw = () => {
    const index = Math.min(Math.floor(position.get()), route.length - 1);
    const current = loaded[route[index] ?? 0];
    const next = loaded[route[index + 1] ?? -1] ?? current;
    if (!(current && next)) {
      return;
    }
    bind(0, current.paint);
    bind(1, current.map);
    bind(2, next.paint);
    bind(3, next.map);
    gl.uniform4f(uniform("uCover"), ...coverOf(current, width, height));
    gl.uniform4f(uniform("uNextCover"), ...coverOf(next, width, height));
    gl.uniform2f(uniform("uSize"), width, height);
    gl.uniform1f(uniform("uTime"), seconds);
    gl.uniform1f(uniform("uWipe"), position.get() - index);
    gl.uniform1f(uniform("uMist"), mist.get());
    gl.uniform3f(
      uniform("uSun"),
      sunX.get() * width,
      sunY.get() * height,
      sunRadius.get()
    );
    gl.uniform1f(uniform("uDusk"), dusk.get());
    gl.uniform3f(
      uniform("uLantern"),
      lanternX.get(),
      lanternY.get(),
      lanternGlow.get()
    );
    const [chimneyX = 0, chimneyY = 0] = current.painting.chimney ?? [];
    gl.uniform3f(uniform("uChimney"), chimneyX, chimneyY, chimneyX ? 1 : 0);
    ripples = ripples.filter(({ born }) => seconds - born < rippleSeconds);
    gl.uniform3fv(
      uniform("uRipples"),
      Array.from({ length: rippleSlots }, (_, slot) => ripples[slot]).flatMap(
        (ripple) =>
          ripple
            ? [ripple.x, ripple.y, seconds - ripple.born]
            : [0, 0, noRipple]
      )
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const advance = ({ delta }: { delta: number }) => {
    seconds += delta / 1000;
    draw();
  };

  const stop = () => {
    isRunning = false;
    cancelFrame(advance);
  };

  new ResizeObserver(() => {
    const ratio = Math.min(window.devicePixelRatio, maxPixelRatio);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw();
  }).observe(canvas);

  canvas.addEventListener("webglcontextlost", () => {
    stop();
    canvas.classList.remove("is-live");
  });
  canvas.classList.add("is-live");

  return {
    position,
    mist,
    sunX,
    sunY,
    sunRadius,
    dusk,
    lanternX,
    lanternY,
    lanternGlow,
    ripple(x: number, y: number) {
      ripples = [...ripples, { x, y, born: seconds }].slice(-rippleSlots);
    },
    seconds: () => seconds,
    setRoute(next: readonly number[]) {
      route = next;
    },
    setRunning(shouldRun: boolean) {
      if (shouldRun === isRunning) {
        return;
      }
      if (shouldRun) {
        isRunning = true;
        frame.render(advance, true);
      } else {
        stop();
      }
    },
  };
};

export type Landscape = NonNullable<
  Awaited<ReturnType<typeof createLandscape>>
>;
