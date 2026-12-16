import { mkdir } from "node:fs/promises";

import sharp from "sharp";

const painted = new URL("../public/", import.meta.url);
const maps = new URL("../public/maps/", import.meta.url);
const mapWidth = 1000;
const farDepth = 0.22;

const landscapes = [
  {
    name: "river",
    size: [1400, 876],
    skyline: {
      path: "M0 360H120L370 356L720 408L860 396L1010 410L1150 400L1190 346L1240 400L1360 290L1400 330V876H0Z",
    },
    water:
      "M0 694L330 686L480 678L632 666L560 642L410 628L330 616L420 608L700 600L790 592L840 586L868 590L760 606L680 620L960 628L1250 637L1400 641V876H0Z",
    still:
      "M592 762L650 758L700 742L740 752L736 778L650 782L600 778ZM0 640L80 640L145 700L130 760L200 750L275 788L265 876H0ZM1270 690L1290 690L1330 670L1400 670V876H1110L1130 840L1200 780L1290 770Z",
    sway: "M0 650L84 636L146 700L130 760L200 745L285 785L265 876H0ZM1265 690L1335 670L1400 720V876H1110L1130 840L1200 778L1290 770Z",
    breeze: "",
  },
  {
    name: "lake",
    size: [1400, 1050],
    skyline: { clouds: 0.25, end: 0.336 },
    water: "M0 414L250 412L700 408L1150 410L1400 416V1050H0Z",
    still:
      "M0 585L70 585L130 620L180 680L240 700L285 765L262 860L360 862L420 900L550 935L690 970L860 1000L930 1050H0ZM1400 840L1330 840L1250 875L1130 935L940 960L900 1050H1400Z",
    sway: "M0 585L70 585L130 620L180 680L240 700L285 765L262 860L180 900L100 940L350 1000L570 925L690 970L860 1010L930 1050H0ZM1400 830L1330 835L1250 870L1130 930L940 960L900 1050H1400Z",
    breeze: "",
  },
  {
    name: "meadow",
    size: [1400, 1050],
    skyline: { clouds: 0.36, end: 0.522 },
    water: "",
    still: "",
    sway: "M0 0H320L215 155L150 270L50 340H0ZM0 780L110 790L270 885L380 900L560 920L800 900L560 1050H0ZM1400 700L1330 705L1180 815L1120 900L960 940L800 1050H1400Z",
    breeze:
      "M0 600L300 640L1180 665L1240 720L1000 830L1010 890L560 1050H0ZM1400 655L1300 680L1290 740L1080 830L1110 880L800 1050H1400Z",
  },
  {
    name: "pines",
    size: [1400, 1050],
    skyline: {
      path: "M0 665L60 662L160 715L165 772L230 766L300 776L370 785L430 782L530 788L610 793L700 783L800 768L880 771L960 755L1050 744L1130 750L1210 766L1330 758L1400 765V1050H0Z",
    },
    water: "",
    still: "",
    sway: "M0 665L60 662L160 715L165 830L300 850L300 910L430 940L480 1050H0ZM1130 915L1200 935L1300 940L1380 905L1400 1050H470L490 960L600 1000Z",
    breeze: "",
  },
  {
    name: "night",
    size: [1400, 876],
    skyline: {
      path: "M0 600L36 572L70 598L320 572L680 622L940 612L1100 620L1130 525L1170 600L1225 552L1300 580L1340 448L1400 520V876H0Z",
    },
    water:
      "M0 797L320 792L400 785L250 776L560 772L680 766L770 764L800 770L700 787L1400 790V876H0Z",
    still: "",
    sway: "",
    breeze: "",
  },
];

const softShapes = ([width, height], shapes, blur) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${mapWidth}" height="${Math.round((mapWidth * height) / width)}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%"/>${shapes}</svg>`
    )
  )
    .removeAlpha()
    .blur(blur)
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });

const percentile = (values, part) =>
  values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * part)];

const tracedGround = async ({ name, skyline }) => {
  const { data, info } = await sharp(new URL(`${name}.webp`, painted).pathname)
    .resize({ width: mapWidth })
    .blur(1.2)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const skylineAt = Array.from({ length: info.width }, () => 0);
  for (let y = 0; y < info.height; y += 1) {
    const row = data.subarray(y * info.width, (y + 1) * info.width);
    const clear = y > skyline.clouds * info.height;
    const darkest = clear
      ? percentile([...row], 0.995) - 26
      : percentile([...row], 0.5) * 0.78;
    for (let x = 0; x < info.width; x += 1) {
      const isGround = y > skyline.end * info.height || row[x] < darkest;
      if (isGround && !skylineAt[x]) {
        skylineAt[x] = y;
      }
    }
  }
  const evened = skylineAt.map((_, x) =>
    percentile(skylineAt.slice(Math.max(0, x - 3), x + 4), 0.5)
  );
  return Uint8Array.from({ length: info.width * info.height }, (_, index) =>
    Math.floor(index / info.width) >= evened[index % info.width] ? 255 : 0
  );
};

const drawnGround = async ({ size, skyline }) => {
  const { data } = await softShapes(
    size,
    `<path fill="white" d="${skyline.path}"/>`,
    0.8
  );
  return data;
};

const drawMap = async (landscape) => {
  const { name, size, skyline, water, still, sway, breeze } = landscape;
  const { data: waterData, info } = await softShapes(
    size,
    `<path fill="white" d="${water}"/><path fill="black" d="${still}"/>`,
    4
  );
  const { data: swayData } = await softShapes(
    size,
    `<path fill="white" fill-opacity="0.4" d="${breeze}"/><path fill="white" d="${sway}"/>`,
    7
  );
  const ground = await (skyline.path
    ? drawnGround(landscape)
    : tracedGround(landscape));
  const pixels = Buffer.alloc(info.width * info.height * 3);
  for (let index = 0; index < info.width * info.height; index += 1) {
    const height = Math.floor(index / info.width) / info.height;
    const depth = farDepth + (1 - farDepth) * height * height;
    pixels[index * 3] = waterData[index];
    pixels[index * 3 + 1] = swayData[index];
    pixels[index * 3 + 2] = ground[index] * depth;
  }
  await sharp(pixels, {
    raw: { width: info.width, height: info.height, channels: 3 },
  })
    .webp({ quality: 88, smartSubsample: true })
    .toFile(new URL(`${name}.webp`, maps).pathname);
};

await mkdir(maps, { recursive: true });
await Promise.all(landscapes.map(drawMap));
