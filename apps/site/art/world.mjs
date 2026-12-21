import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const width = 8192;
const above = 448;
const below = 448;
const height = above + below;
const slot = width / 8;
const once = (Math.PI * 2) / width;
const placeAt = (index) => index * slot + slot / 2;

let seed = 7;
const random = () => {
  seed = (seed * 16_807) % 2_147_483_647;
  return seed / 2_147_483_647;
};
const between = (low, high) => low + (high - low) * random();
const pick = (items) => items[Math.floor(random() * items.length)];
const points = (list) =>
  list.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
const polygon = (list, fill, more = "") =>
  `<polygon points="${points(list)}" fill="${fill}" ${more}/>`;
const box = ([x, y, w, h], fill, more = "") =>
  `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" ${more}/>`;

const firTones = {
  near: ["#1f4740", "#2a584a", "#3f6e55"],
  middle: ["#2d584e", "#386759", "#4c7a66"],
  far: ["#567f7c", "#608a85", "#6d958d"],
};
const bushTones = {
  green: ["#4c6b3c", "#6d8846", "#93a659"],
  deep: ["#365a42", "#4a6f4a", "#65864f"],
  gold: ["#6f6a30", "#a08a37", "#c9a546"],
  heather: ["#5b5470", "#7d6b86", "#b58a9c"],
};

const bough = ([x, top, half, drop], fill) => {
  const teeth = Math.max(4, Math.round(half / 8));
  const edge = Array.from({ length: teeth * 2 + 1 }, (_, index) => {
    const along = (index / (teeth * 2)) * 2 - 1;
    const sag = drop * (0.62 + 0.38 * Math.abs(along));
    const tooth = index % 2 ? -drop * between(0.08, 0.17) : between(0, 5);
    return [x + along * half * between(0.94, 1.05), top + sag + tooth];
  });
  return polygon([[x, top], ...edge.toReversed()], fill);
};

const fir = (x, tall, kind = "near") => {
  const foot = above + (kind === "far" ? 6 : 10);
  const [dark, middle, light] = firTones[kind];
  const brightBough = kind === "near" ? "#244f45" : middle;
  const layers = Math.max(6, Math.round(tall / 27));
  const half = tall * between(0.2, 0.25);
  const trunk = box(
    [x - tall * 0.016, foot - tall * 0.14, tall * 0.032, tall * 0.16],
    "#4b3a2e"
  );
  const core = polygon(
    [
      [x, foot - tall],
      [x + half * 0.66, foot - tall * 0.1],
      [x - half * 0.66, foot - tall * 0.1],
    ],
    dark
  );
  const boughs = Array.from({ length: layers }, (_, index) => {
    const share = 1 - index / layers;
    const top = foot - tall + (tall * 0.9 * (layers - 1 - index)) / layers;
    const reach = half * share ** 0.85 * between(0.9, 1.08) + 3;
    const drop = (tall / layers) * 2.15;
    const strokes = Array.from({ length: Math.round(reach / 8) }, () => {
      const side = between(-0.85, 0.5);
      const startX = x + side * reach * 0.8;
      const startY = top + drop * (0.36 + Math.abs(side) * 0.3);
      return `<path d="M${startX.toFixed(1)} ${startY.toFixed(1)}q${(side * 6).toFixed(1)} ${(drop * 0.16).toFixed(1)} ${(side * 13).toFixed(1)} ${(drop * 0.22).toFixed(1)}" stroke="${side < 0 ? light : middle}" stroke-width="${between(1.6, 3).toFixed(1)}" stroke-linecap="round" fill="none" opacity="0.75"/>`;
    });
    return (
      bough([x, top, reach, drop], index % 2 ? dark : brightBough) +
      strokes.join("")
    );
  });
  const tip = polygon(
    [
      [x, foot - tall - tall * 0.05],
      [x + 3, foot - tall + 12],
      [x - 3, foot - tall + 12],
    ],
    dark
  );
  return trunk + core + boughs.join("") + tip;
};

const blob = ([x, y, radius], fill, opacity = 1) => {
  const lobes = Math.max(9, Math.round(radius / 3.4));
  const path = Array.from({ length: lobes }, (_, index) => {
    const angle = (index / lobes) * Math.PI * 2;
    const reach = radius * between(0.8, 0.94);
    return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach * 0.86];
  });
  const size = ((Math.PI * 2 * radius) / lobes) * 0.62;
  return `<g fill="${fill}" opacity="${opacity}">${polygon(path, fill)}${path.map(([cx, cy]) => `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(size * between(0.8, 1.15)).toFixed(1)}"/>`).join("")}</g>`;
};

const leaves = ([x, y, radius], [dark, middle, light]) => {
  const clumps = Array.from({ length: 7 }, () => {
    const angle = between(Math.PI * 0.85, Math.PI * 2.05);
    const reach = radius * between(0.15, 0.6);
    return blob(
      [
        x + Math.cos(angle) * reach,
        y + Math.sin(angle) * reach,
        radius * between(0.24, 0.38),
      ],
      middle
    );
  });
  const shine = Array.from({ length: 6 }, () => {
    const angle = between(Math.PI * 1.05, Math.PI * 1.75);
    const reach = radius * between(0.35, 0.72);
    return blob(
      [
        x + Math.cos(angle) * reach,
        y + Math.sin(angle) * reach,
        radius * between(0.12, 0.22),
      ],
      light
    );
  });
  return blob([x, y, radius], dark) + clumps.join("") + shine.join("");
};

const bush = (x, radius, kind = "green") =>
  leaves([x, above + 8 - radius * 0.42, radius], bushTones[kind]) +
  (random() > 0.4
    ? leaves(
        [x + radius * 0.95, above + 8 - radius * 0.24, radius * 0.62],
        bushTones[kind]
      )
    : "");

const oak = (x, tall, kind = "gold") => {
  const foot = above + 14;
  const trunk = `<path d="M${x - tall * 0.07} ${foot}Q${x - tall * 0.025} ${foot - tall * 0.2} ${x - tall * 0.04} ${foot - tall * 0.6}L${x + tall * 0.04} ${foot - tall * 0.6}Q${x + tall * 0.03} ${foot - tall * 0.2} ${x + tall * 0.08} ${foot}Z" fill="#6b4a35"/><path d="M${x - tall * 0.02} ${foot - 6}Q${x} ${foot - tall * 0.2} ${x - tall * 0.016} ${foot - tall * 0.5}" stroke="#8d6647" stroke-width="5" fill="none"/>`;
  const crown = [
    [-0.24, 0.5, 0.2],
    [0.26, 0.5, 0.21],
    [0, 0.56, 0.26],
    [-0.14, 0.76, 0.22],
    [0.15, 0.75, 0.21],
  ];
  return (
    trunk +
    crown
      .map(([dx, dy, r]) =>
        leaves([x + dx * tall, foot - dy * tall, r * tall], bushTones[kind])
      )
      .join("")
  );
};

const lit = "#ffc861";
const pane = ([x, y, w, h], frame = "#6a4128") =>
  box([x - 4, y - 4, w + 8, h + 8], frame) +
  box([x, y, w, h], lit) +
  box([x + w / 2 - 1.5, y, 3, h], frame) +
  box([x, y + h / 2 - 1.5, w, 3], frame);
const door = ([x, w, h], fill) =>
  `${
    box([x, above + 8 - h, w, h], fill, 'rx="3"') +
    box([x + w * 0.2, above + 8 - h + 9, w * 0.6, h * 0.28], lit, 'rx="2"')
  }<circle cx="${x + w * 0.8}" cy="${above - h * 0.42}" r="2.6" fill="#f3dfb4"/>`;
const planks = ([x, y, w, h], stroke, step = 11) =>
  Array.from(
    { length: Math.floor(h / step) },
    (_, index) =>
      `<path d="M${x} ${y + (index + 1) * step}h${w}" stroke="${stroke}" stroke-width="1.6" opacity="0.6"/>`
  ).join("");
const tiles = (corners, stroke) => {
  const [[left, top], [right], [lowRight, low], [lowLeft]] = corners;
  return Array.from({ length: 4 }, (_, index) => {
    const share = (index + 1) / 5;
    const y = top + (low - top) * share;
    return `<path d="M${left + (lowLeft - left) * share} ${y}L${right + (lowRight - right) * share} ${y}" stroke="${stroke}" stroke-width="2" opacity="0.5" stroke-dasharray="13 4"/>`;
  }).join("");
};
const smokeStack = (x, y, h) =>
  box([x, y, 20, h], "#9a5a3c") +
  box([x - 3, y - 5, 26, 8], "#7b452f") +
  planks([x, y, 20, h], "#7b452f", 9);

const house = ({
  x,
  w,
  wall,
  gable,
  roof,
  roofLine,
  line,
  h = 96,
  rise = 62,
  isPlank = true,
  stack = 0.72,
}) => {
  const foot = above + 8;
  const top = foot - h;
  const front = w * 0.42;
  const ridge = [
    [x + front / 2, top - rise],
    [x + w - 22, top - rise],
    [x + w + 16, top + 8],
    [x + front + 8, top + 8],
  ];
  return [
    smokeStack(x + w * stack, top - rise - 26, 46),
    box([x + front, top, w - front, h], wall),
    box([x + front, top, w - front, 14], "#2b1c16", 'opacity="0.25"'),
    polygon(
      [
        [x, foot],
        [x, top],
        [x + front / 2, top - rise],
        [x + front, top],
        [x + front, foot],
      ],
      gable
    ),
    isPlank ? planks([x, top - 4, w, h], line) : "",
    polygon(ridge, roof),
    tiles(ridge, roofLine),
    polygon(
      [
        [x - 16, top + 10],
        [x + front / 2, top - rise - 9],
        [x + front + 16, top + 10],
        [x + front + 4, top + 12],
        [x + front / 2, top - rise + 8],
        [x - 4, top + 12],
      ],
      roofLine
    ),
  ].join("");
};

const cabin = (x) =>
  house({
    x,
    w: 236,
    wall: "#8a4c2c",
    gable: "#a65f35",
    roof: "#77685e",
    roofLine: "#5c4f48",
    line: "#6e3a22",
  }) +
  pane([x + 32, above - 62, 34, 36]) +
  pane([x + 126, above - 56, 30, 32]) +
  door([x + 182, 32, 62], "#4b3324");

const lamp = (x, tall = 120) =>
  `${box(
    [x - 2, above + 8 - tall, 4, tall],
    "#2f4a44"
  )}<circle cx="${x}" cy="${above - tall}" r="26" fill="${lit}" opacity="0.16"/><circle cx="${x}" cy="${above - tall}" r="9" fill="${lit}"/>${polygon(
    [
      [x - 11, above - tall - 7],
      [x + 11, above - tall - 7],
      [x, above - tall - 17],
    ],
    "#2f4a44"
  )}`;

const station = (x) => {
  const deck =
    box([x - 60, above - 12, 420, 26], "#b59a76") +
    box([x - 60, above - 14, 420, 6], "#e0c79d");
  const clock = `<circle cx="${x + 43}" cy="${above - 138}" r="15" fill="#f8ecd2" stroke="#37594f" stroke-width="4"/><path d="M${x + 43} ${above - 138}v-9M${x + 43} ${above - 138}l6 5" stroke="#37594f" stroke-width="2.6"/>`;
  const canopy =
    polygon(
      [
        [x + 196, above - 104],
        [x + 352, above - 104],
        [x + 366, above - 88],
        [x + 196, above - 88],
      ],
      "#37594f"
    ) +
    [226, 336]
      .map((dx) => box([x + dx, above - 88, 6, 78], "#37594f"))
      .join("");
  const sign =
    box([x + 246, above - 78, 74, 26], "#2f5b54", 'rx="4"') +
    box([x + 254, above - 69, 40, 4], "#f8ecd2") +
    box([x + 254, above - 62, 28, 4], lit);
  return (
    house({
      x,
      w: 204,
      wall: "#d9c193",
      gable: "#ecd9ae",
      roof: "#a5583c",
      roofLine: "#84432f",
      line: "#c7ab7a",
      isPlank: false,
      h: 106,
      rise: 66,
    }) +
    clock +
    pane([x + 24, above - 84, 38, 44], "#37594f") +
    pane([x + 104, above - 74, 28, 36], "#37594f") +
    door([x + 150, 34, 72], "#37594f") +
    canopy +
    sign +
    deck +
    lamp(x - 36, 108)
  );
};

const train = (x) => {
  const coach = (start, isEngine) => {
    const body = `<path d="M${start} ${above - 4}v-70q0-14 14-14h${isEngine ? 116 : 152}${isEngine ? "q34 4 40 48v36" : "q14 0 14 14v70"}z" fill="#e9dcba"/>`;
    const belt = box([start, above - 36, isEngine ? 168 : 180, 32], "#2f6157");
    const windows = Array.from({ length: isEngine ? 3 : 5 }, (_, index) =>
      box([start + 14 + index * 32, above - 74, 22, 26], lit, 'rx="4"')
    ).join("");
    const wheels = [30, 60, 118, 146]
      .map(
        (dx) =>
          `<circle cx="${start + dx}" cy="${above}" r="10" fill="#22362f"/><circle cx="${start + dx}" cy="${above}" r="4" fill="#8ea08b"/>`
      )
      .join("");
    return body + belt + windows + wheels;
  };
  return (
    coach(x, false) +
    coach(x + 186, false) +
    coach(x + 372, true) +
    box([x - 90, above + 8, 780, 5], "#59493d")
  );
};

const shop = ([x, w, h], [wall, trim, stripe, roof]) => {
  const foot = above + 8;
  const top = foot - h;
  const stripes = Array.from({ length: 8 }, (_, index) => {
    const step = (w - 12) / 8;
    const left = x + 6 + index * step;
    const tone = index % 2 ? "#f6ead0" : stripe;
    return `${polygon(
      [
        [left, foot - 84],
        [left + step, foot - 84],
        [left + step + 1, foot - 62],
        [left, foot - 62],
      ],
      tone
    )}<ellipse cx="${left + step / 2}" cy="${foot - 62}" rx="${step / 2}" ry="6" fill="${tone}"/>`;
  }).join("");
  return [
    smokeStack(x + w * 0.16, top - 58, 40),
    polygon(
      [
        [x - 8, top + 4],
        [x + 18, top - 46],
        [x + w - 18, top - 46],
        [x + w + 8, top + 4],
      ],
      roof
    ),
    tiles(
      [
        [x + 18, top - 46],
        [x + w - 18, top - 46],
        [x + w + 8, top + 4],
        [x - 8, top + 4],
      ],
      "#4b3b38"
    ),
    box([x, top, w, h], wall),
    box([x + w - 16, top, 16, h], "#3b2a22", 'opacity="0.14"'),
    box([x - 5, top, w + 10, 8], trim),
    pane([x + w * 0.16, top + 26, 24, 34], trim),
    pane([x + w * 0.62, top + 26, 24, 34], trim),
    box([x + 12, foot - 58, w * 0.5, 48], trim),
    box([x + 17, foot - 53, w * 0.5 - 10, 38], lit),
    door([x + w * 0.66, w * 0.22, 58], trim),
    stripes,
  ].join("");
};

const clinic = (x) => {
  const foot = above + 8;
  const top = foot - 124;
  const cross =
    box([x + 100, top - 32, 12, 36], "#3f8168") +
    box([x + 88, top - 20, 36, 12], "#3f8168");
  const windows = [22, 64, 136, 178]
    .map((dx) => pane([x + dx, top + 22, 24, 30], "#4b7a70"))
    .join("");
  return [
    `<path d="M${x + 56} ${top}v-18q0-34 50-34t50 34v18z" fill="#f3ead4"/>`,
    cross,
    box([x, top, 222, 124], "#f3ead4"),
    box([x + 204, top, 18, 124], "#37463f", 'opacity="0.14"'),
    box([x - 6, top - 2, 234, 9], "#4b7a70"),
    windows,
    pane([x + 22, top + 74, 40, 30], "#4b7a70"),
    pane([x + 160, top + 74, 40, 30], "#4b7a70"),
    door([x + 94, 36, 60], "#4b7a70"),
  ].join("");
};

const phoneBox = (x) => {
  const top = above - 92;
  return (
    box([x, top, 46, 100], "#b4493a", 'rx="5"') +
    box([x - 3, top - 4, 52, 12], "#93382e", 'rx="4"') +
    box([x + 8, top + 16, 30, 64], lit) +
    [1, 2]
      .map((n) => box([x + 7 + n * 10, top + 16, 2.4, 64], "#b4493a"))
      .join("") +
    [1, 2, 3]
      .map((n) => box([x + 8, top + 16 + n * 16, 30, 2.4], "#b4493a"))
      .join("")
  );
};

const bulbs = (from, to, y) => {
  const string = `<path d="M${from} ${y}Q${(from + to) / 2} ${y + 44} ${to} ${y}" stroke="#4a3a35" stroke-width="2" fill="none"/>`;
  const count = 9;
  return (
    string +
    Array.from({ length: count }, (_, index) => {
      const t = (index + 0.5) / count;
      const cx = from + (to - from) * t;
      const cy = y + 88 * t * (1 - t) + 6;
      return `<circle cx="${cx}" cy="${cy}" r="12" fill="${lit}" opacity="0.2"/><circle cx="${cx}" cy="${cy}" r="4.6" fill="${lit}"/>`;
    }).join("")
  );
};

const table = (x) =>
  `${box(
    [x - 2, above - 28, 4, 36],
    "#4a3a35"
  )}<path d="M${x - 24} ${above - 22}q24 10 48 0l-4-10h-40z" fill="#f4e6cc"/>${box(
    [x - 22, above - 33, 44, 5],
    "#fff6e2"
  )}<circle cx="${x + 4}" cy="${above - 40}" r="4" fill="${lit}"/>${[-38, 38]
    .map(
      (dx) =>
        box([x + dx - 9, above - 18, 18, 4], "#8c5237") +
        box([x + dx + (dx < 0 ? -9 : 6), above - 42, 3, 50], "#8c5237") +
        box([x + dx + (dx < 0 ? 6 : -9), above - 16, 3, 24], "#8c5237")
    )
    .join("")}`;

const restaurant = (x) =>
  shop([x, 190, 146], ["#b4604a", "#5a2f2b", "#8d3b3a", "#6b5560"]) +
  box([x + 214, above - 112, 4, 120], "#4a3a35") +
  box([x + 424, above - 112, 4, 120], "#4a3a35") +
  bulbs(x + 190, x + 216, above - 116) +
  bulbs(x + 216, x + 426, above - 112) +
  table(x + 276) +
  table(x + 372);

const cottage = (x) =>
  house({
    x,
    w: 216,
    wall: "#c7b48f",
    gable: "#dccaa3",
    roof: "#4f6a5d",
    roofLine: "#3b5348",
    line: "#b39d75",
    h: 84,
    rise: 64,
  }) +
  pane([x + 30, above - 56, 32, 32], "#5d4634") +
  pane([x + 112, above - 50, 28, 28], "#5d4634") +
  door([x + 162, 32, 58], "#8a4c2c");

const bench = (x) =>
  box([x, above - 20, 74, 6], "#8a5a38") +
  box([x, above - 40, 74, 6], "#9c6a43") +
  box([x, above - 30, 74, 5], "#9c6a43") +
  [6, 62].map((dx) => box([x + dx, above - 42, 5, 50], "#4b3a2e")).join("");

const fence = (from, count) =>
  Array.from({ length: count }, (_, index) =>
    box([from + index * 24, above - 30, 7, 40], "#ead9b4", 'rx="3"')
  ).join("") +
  box([from - 6, above - 22, count * 24, 5], "#dcc79c") +
  box([from - 6, above - 8, count * 24, 5], "#dcc79c");

const mailbox = (x) =>
  `${box(
    [x, above - 34, 5, 42],
    "#6b4a35"
  )}<path d="M${x - 14} ${above - 34}v-12q0-9 9-9h14q9 0 9 9v12z" fill="#b4493a"/>${box(
    [x + 12, above - 60, 3, 14],
    "#f3dfb4"
  )}`;

const blanket = (x) =>
  `${
    polygon(
      [
        [x, above + 14],
        [x + 22, above - 2],
        [x + 126, above - 2],
        [x + 112, above + 14],
      ],
      "#b4493a"
    ) +
    [0.25, 0.5, 0.75]
      .map(
        (t) =>
          `<path d="M${x + 22 + 104 * t} ${above - 2}L${x + 112 * t} ${above + 14}" stroke="#f4e6cc" stroke-width="4"/>`
      )
      .join("") +
    box([x + 84, above - 24, 34, 22], "#a9743f", 'rx="4"')
  }<path d="M${x + 88} ${above - 24}q13-20 26 0" stroke="#8a5a30" stroke-width="3.4" fill="none"/>`;

const grassTones = ["#7d9549", "#92a654", "#6c8843", "#a3b25c"];
const stopsOfGround = [
  [0, "#8a994f"],
  [0.25, "#99a253"],
  [0.42, "#c0aa52"],
  [0.56, "#d0a94c"],
  [0.68, "#b09a58"],
  [0.8, "#869a58"],
  [1, "#8a994f"],
];
const deepOfGround = [
  [0, "#4f7442"],
  [0.25, "#5d7c45"],
  [0.42, "#86833f"],
  [0.56, "#9a7f39"],
  [0.68, "#75714a"],
  [0.8, "#4f7049"],
  [1, "#4f7442"],
];
const gradient = (id, list) =>
  `<linearGradient id="${id}">${list.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join("")}</linearGradient>`;

const turf = () => {
  const edge = [];
  for (let x = 0; x <= width; x += 7) {
    edge.push([
      x,
      above +
        5 +
        Math.sin((x / width) * Math.PI * 2 * 23) * 3 +
        (edge.length % 2 ? -between(5, 12) : 0),
    ]);
  }
  const [[, firstY]] = edge;
  edge.at(-1)[1] = firstY;
  return `<g>${polygon([[0, height], ...edge, [width, height]], "url(#grass)")}<rect y="${above + 60}" width="${width}" height="${below - 60}" fill="url(#deep)" mask="url(#sink)"/></g>`;
};

const strokesOfGrass = () =>
  Array.from({ length: 5200 }, () => {
    const x = between(0, width);
    const depth = random() ** 1.5 * 330;
    const tall = between(7, 17) * (1 + depth / 260);
    const isGold = x / width > 0.38 && x / width < 0.72;
    const tone = isGold
      ? pick(["#dcbb62", "#b8923d", "#e6c873", "#a3883f"])
      : pick(grassTones);
    return `<path d="M${x.toFixed(0)} ${(above + 16 + depth).toFixed(0)}q${between(-4, 4).toFixed(1)} ${(-tall / 2).toFixed(1)} ${between(-7, 7).toFixed(1)} ${(-tall).toFixed(1)}" stroke="${tone}" stroke-width="${between(1.4, 3).toFixed(1)}" stroke-linecap="round" fill="none" opacity="${between(0.35, 0.85).toFixed(2)}"/>`;
  }).join("");

const daisy = (x, y, r) =>
  `<path d="M${x} ${y}q2 ${r * 1.4} 0 ${r * 3}" stroke="#5d7740" stroke-width="2" fill="none"/>${Array.from(
    { length: 9 },
    (_, index) =>
      `<ellipse cx="${x}" cy="${y - r * 0.62}" rx="${r * 0.2}" ry="${r * 0.44}" fill="#fbf3df" transform="rotate(${index * 40} ${x} ${y})"/>`
  ).join("")}<circle cx="${x}" cy="${y}" r="${r * 0.3}" fill="#dda23a"/>`;
const bell = (x, y, r) =>
  `<path d="M${x} ${y + r * 3}q-3 ${-r * 2} 0 ${-r * 3.4}" stroke="#5d7740" stroke-width="2" fill="none"/>${[
    0, 1, 2,
  ]
    .map(
      (n) =>
        `<circle cx="${x + (n % 2 ? 4 : -3)}" cy="${y + n * r * 0.7}" r="${r * 0.34}" fill="#b98bb0"/>`
    )
    .join("")}`;
const flowers = () =>
  Array.from({ length: 44 }, () => {
    const middle = between(0, width);
    const depth = between(40, 250);
    return Array.from({ length: Math.round(between(2, 6)) }, () => {
      const x = middle + between(-70, 70);
      const y = above + depth + between(-18, 24);
      const r = between(6, 9.5) * (1 + depth / 500);
      return x / width > 0.62 && x / width < 0.86
        ? bell(x, y, r)
        : daisy(x, y, r);
    }).join("");
  }).join("");

const path = () => {
  const line = Array.from({ length: 129 }, (_, index) => [
    (index / 128) * width,
    above +
      112 +
      Math.sin((index / 128) * Math.PI * 2 * 7) * 34 +
      Math.sin((index / 128) * Math.PI * 2 * 3) * 18,
  ]);
  const edge = (shift) =>
    line.map(([x, y]) => [x, y + shift * (1 + Math.sin(x * once * 7) * 0.16)]);
  return (
    polygon([...edge(-15), ...edge(17).toReversed()], "#d9b27a") +
    polygon([...edge(6), ...edge(17).toReversed()], "#c39a63", 'opacity="0.6"')
  );
};

const pond = (x) =>
  `<ellipse cx="${x}" cy="${above + 46}" rx="180" ry="24" fill="#7fa9b5"/><ellipse cx="${x - 20}" cy="${above + 41}" rx="120" ry="10" fill="#a9c9cd"/><path d="M${x - 50} ${above + 34}q44 22 92 0l-8 16q-38 12-76 0z" fill="#8a4c2c"/><path d="M${x - 50} ${above + 34}q44 14 92 0" stroke="#c98a5a" stroke-width="4" fill="none"/>`;

const woods = () => {
  const behind = [];
  for (let x = 20; x < width - 20; x += between(38, 120)) {
    const isMeadow = x > slot * 3.9 && x < slot * 5.1;
    if (!isMeadow || random() > 0.72) {
      behind.push(fir(x, between(96, 190), "far"));
    }
  }
  return behind.join("");
};

const groves = [
  [0.14, 300],
  [0.24, 220],
  [0.73, 250],
  [0.83, 330],
  [0.92, 230],
  [1.06, 190],
  [1.98, 270],
  [2.9, 210],
  [3.02, 290],
  [3.12, 180],
  [5.94, 250],
  [6.04, 320],
  [6.82, 290],
  [6.94, 360],
  [7.08, 270],
  [7.2, 340],
  [7.36, 250],
  [7.5, 350],
  [7.62, 290],
  [7.76, 340],
  [7.9, 250],
];
const shrubs = [
  [0.1, 44, "green"],
  [0.36, 34, "deep"],
  [0.7, 46, "green"],
  [0.97, 38, "green"],
  [1.16, 34, "deep"],
  [1.92, 44, "green"],
  [2.1, 36, "green"],
  [2.82, 40, "green"],
  [3.2, 32, "deep"],
  [3.82, 42, "green"],
  [4.02, 36, "gold"],
  [4.22, 46, "gold"],
  [4.86, 40, "gold"],
  [5.02, 48, "gold"],
  [5.2, 34, "gold"],
  [5.88, 40, "heather"],
  [6.12, 38, "deep"],
  [6.74, 42, "deep"],
  [7, 40, "heather"],
  [7.3, 46, "deep"],
  [7.56, 40, "heather"],
  [7.84, 44, "green"],
];

const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>${gradient("grass", stopsOfGround)}${gradient("deep", deepOfGround)}<linearGradient id="fall" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><mask id="sink" maskUnits="userSpaceOnUse" x="0" y="${above}" width="${width}" height="${below}"><rect y="${above + 60}" width="${width}" height="${below}" fill="url(#fall)"/></mask></defs>
${woods()}
${groves.map(([at, tall]) => fir(at * slot, tall, tall > 240 ? "near" : "middle")).join("")}
${oak(placeAt(4) - 10, 330)}${oak(placeAt(2) + 330, 210, "green")}${oak(placeAt(3) - 300, 220, "green")}
${shrubs.map(([at, size, kind]) => bush(at * slot, size, kind)).join("")}
${cabin(placeAt(0) - 130)}${mailbox(placeAt(0) + 150)}${fence(placeAt(0) - 330, 7)}
${train(placeAt(1) - 650)}${station(placeAt(1) - 60)}
${shop([placeAt(2) - 250, 160, 168], ["#e2c48d", "#5a4634", "#b4603f", "#8c5a48"])}${shop([placeAt(2) - 84, 176, 196], ["#8fae9c", "#2f5b54", "#2f6157", "#596a70"])}${shop([placeAt(2) + 98, 152, 154], ["#d99d7c", "#6b3d33", "#c08a36", "#75565a"])}${lamp(placeAt(2) - 282)}
${clinic(placeAt(3) - 120)}${phoneBox(placeAt(3) + 138)}${lamp(placeAt(3) + 222, 112)}
${blanket(placeAt(4) + 96)}
${restaurant(placeAt(5) - 190)}
${cottage(placeAt(6) - 170)}${bench(placeAt(6) + 92)}
${turf()}${strokesOfGrass()}${path()}${pond(placeAt(6) + 200)}${flowers()}
</svg>`;

const { data } = await sharp(Buffer.from(picture), {
  limitInputPixels: false,
  unlimited: true,
})
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const fadedColumns = 4;
for (let y = 0; y < height; y += 1) {
  const sound = (y * width + width - fadedColumns - 1) * 4;
  for (let column = 1; column <= fadedColumns; column += 1) {
    data.copy(data, sound + column * 4, sound, sound + 4);
  }
}

const grain = new Float32Array(width * height);
for (let index = 0; index < grain.length; index += 1) {
  grain[index] = random() - 0.5;
}
const at = (x, y) =>
  grain[Math.max(0, Math.min(height - 1, y)) * width + ((x + width) % width)];
for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    const place = (y * width + x) * 4;
    if (data[place + 3] > 0) {
      const fibre =
        (at(x, y) +
          at(x - 1, y) +
          at(x - 2, y) +
          at(x + 1, y) +
          at(Math.floor(x / 4), Math.floor(y / 2)) * 1.6) *
        9;
      const wash =
        Math.sin(x * once * 21 + Math.sin(y / 47) * 2) *
        Math.sin(y / 39 + x * once * 6) *
        5;
      for (let channel = 0; channel < 3; channel += 1) {
        data[place + channel] = Math.max(
          0,
          Math.min(255, data[place + channel] + fibre + wash)
        );
      }
    }
  }
}

const inPublic = (name) =>
  fileURLToPath(new URL(`../public/${name}`, import.meta.url));

await sharp(data, { raw: { width, height, channels: 4 } })
  .webp({ quality: 74, alphaQuality: 80, effort: 6 })
  .toFile(inPublic("world.webp"));

const restRadius = 860;
const restTurn = 0.5 / 8 - 0.047;
const restWidth = Math.round(restRadius * 2.3);
const restHeight = restRadius;
const restTop = restRadius * 1.3;
const restTint = [1, 0.98, 0.95];
const stripPerPixel = width / (Math.PI * 2 * restRadius);
const smooth = (from, to, value) => {
  const share = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

const sampleStrip = (x, y) => {
  const column = Math.floor(x);
  const row = Math.floor(y);
  const total = [0, 0, 0, 0];
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const weight =
      (dx ? x - column : 1 - x + column) * (dy ? y - row : 1 - y + row);
    const atRow = row + dy;
    if (atRow >= 0) {
      const from =
        (Math.min(height - 1, atRow) * width +
          ((((column + dx) % width) + width) % width)) *
        4;
      const alpha = (data[from + 3] / 255) * weight;
      for (let channel = 0; channel < 3; channel += 1) {
        total[channel] += data[from + channel] * alpha;
      }
      total[3] += alpha;
    }
  }
  return total;
};

const calmColumns = 256;
const calmRow = above + 300;
const calmGround = Array.from({ length: calmColumns }, (_, column) => {
  const total = [0, 0, 0];
  const reach = width / 8;
  const middle = (column / calmColumns) * width;
  const samples = 400;
  for (let index = 0; index < samples; index += 1) {
    const x = middle + (index / samples - 0.5) * reach;
    const painted = sampleStrip(x, calmRow + (index % 20) * 6);
    for (let channel = 0; channel < 3; channel += 1) {
      total[channel] += painted[channel] / samples;
    }
  }
  return total;
});

const rest = Buffer.alloc(restWidth * restHeight * 4);
for (let y = 0; y < restHeight; y += 1) {
  for (let x = 0; x < restWidth; x += 1) {
    const total = [0, 0, 0, 0];
    for (const [dx, dy] of [
      [0.25, 0.25],
      [0.75, 0.25],
      [0.25, 0.75],
      [0.75, 0.75],
    ]) {
      const spokeX = x + dx - restWidth / 2;
      const spokeY = y + dy - restTop;
      const reach = Math.hypot(spokeX, spokeY);
      const along = Math.atan2(spokeX, -spokeY) / (Math.PI * 2) + restTurn;
      const depth = Math.max(0, 1 - reach / restRadius);
      const shade =
        1 -
        smooth(0, 1, depth) * 0.34 -
        smooth(0.35, 1, Math.abs(spokeX / restRadius)) * 0.16;
      const calm = smooth(0.1, 0.5, depth);
      const calmPlace = (along - Math.floor(along)) * calmColumns;
      const calmIndex = Math.floor(calmPlace) % calmColumns;
      const calmShare = calmPlace - Math.floor(calmPlace);
      const calmAt = calmGround[calmIndex];
      const calmNext = calmGround[(calmIndex + 1) % calmColumns];
      const painted = sampleStrip(
        (along - Math.floor(along)) * width,
        above - (reach - restRadius) * stripPerPixel
      );
      for (let channel = 0; channel < 3; channel += 1) {
        const ground =
          painted[channel] * (1 - calm) +
          (calmAt[channel] * (1 - calmShare) + calmNext[channel] * calmShare) *
            calm;
        total[channel] += ground * shade * restTint[channel];
      }
      total[3] += painted[3];
    }
    const to = (y * restWidth + x) * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      rest[to + channel] = total[3]
        ? Math.min(255, total[channel] / total[3])
        : 0;
    }
    rest[to + 3] = Math.round((total[3] / 4) * 255);
  }
}
await sharp(rest, {
  raw: { width: restWidth, height: restHeight, channels: 4 },
})
  .webp({ quality: 66, alphaQuality: 70, effort: 6 })
  .toFile(inPublic("world-at-rest.webp"));

const cutoutScale = 2;
const rim = 7 * cutoutScale;
const rimColor = { r: 250, g: 240, b: 218 };
const cutouts = {
  phone: { draw: () => phoneBox(100), wide: 260 },
  clinic: { draw: () => clinic(100), wide: 440 },
  shops: {
    draw: () =>
      `${shop([100, 160, 168], ["#e2c48d", "#5a4634", "#b4603f", "#8c5a48"])}${shop([266, 176, 196], ["#8fae9c", "#2f5b54", "#2f6157", "#596a70"])}${shop([448, 152, 154], ["#d99d7c", "#6b3d33", "#c08a36", "#75565a"])}`,
    wide: 720,
  },
  restaurant: { draw: () => restaurant(100), wide: 660 },
  train: {
    draw: () =>
      `<clipPath id="rails"><rect x="96" y="0" width="572" height="${height}"/></clipPath><g clip-path="url(#rails)">${train(100)}</g>`,
    wide: 780,
  },
  station: { draw: () => station(160), wide: 640 },
  cottage: { draw: () => cottage(100), wide: 440 },
  oak: { draw: () => oak(260, 330), wide: 520 },
  fir: { draw: () => fir(160, 300), wide: 320 },
  pine: { draw: () => fir(140, 210, "middle"), wide: 280 },
  bush: { draw: () => bush(120, 46), wide: 300 },
  lamp: { draw: () => lamp(80, 130), wide: 160 },
  bench: { draw: () => bench(80), wide: 240 },
  picnic: { draw: () => blanket(80), wide: 300 },
};

const cutOut = async (name, { draw, wide }) => {
  const size = { width: wide * cutoutScale, height: 520 * cutoutScale };
  const { data: paint } = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${wide} 520">${draw()}</svg>`
    )
  )
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const solid = Buffer.alloc(size.width * size.height);
  for (let index = 0; index < solid.length; index += 1) {
    const place = index * 4;
    solid[index] = paint[place + 3] > 140 ? 255 : 0;
    const fibre =
      (grain[index % grain.length] + grain[(index + 1) % grain.length]) * 14;
    for (let channel = 0; channel < 3; channel += 1) {
      paint[place + channel] = Math.max(
        0,
        Math.min(255, paint[place + channel] + fibre)
      );
    }
  }
  const paper = await sharp(solid, { raw: { ...size, channels: 1 } })
    .blur(rim)
    .linear(40, -900)
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  const sheet = await sharp({
    create: { ...size, channels: 3, background: rimColor },
  })
    .joinChannel(paper, { raw: { ...size, channels: 1 } })
    .png()
    .toBuffer();
  const whole = await sharp(sheet)
    .composite([{ input: paint, raw: { ...size, channels: 4 }, blend: "atop" }])
    .png()
    .toBuffer();
  await sharp(whole)
    .trim({ threshold: 1 })
    .webp({ quality: 80, alphaQuality: 90, effort: 6 })
    .toFile(inPublic(`cutouts/${name}.webp`));
};

await mkdir(inPublic("cutouts"), { recursive: true });
await Promise.all(
  Object.entries(cutouts).map(([name, cutout]) => cutOut(name, cutout))
);
