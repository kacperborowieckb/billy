import { drawArm, drawForearm } from "./arms";
import { drawShadow, drawTail, drawTorso } from "./body";
import type { Scene } from "./body";
import { drawHead, drawTeeth } from "./head";
import type { Ink } from "./ink";
import { drawFoot } from "./legs";
import type { Look } from "./look";
import { drawWalkingLeg } from "./paws";
import type { Side } from "./pose";
import { drawChips, drawLog, drawSigns, drawStar } from "./props";
import type { Figure } from "./rig";
import { spaceOf } from "./space";
import { stanceOf } from "./stance";
import {
  drawMagnifier,
  drawPencil,
  drawReceiver,
  drawTelescope,
} from "./tools";

export const standingPoint = { x: 146, y: 240 };

const chestHeight = 172;
const isShown = 0.02;

const isRaised = ({ figure: { pose } }: Scene, side: Side) =>
  pose.log > isShown || pose[`${side}Y`] < chestHeight;

const holdsPencil = ({ figure }: Scene) => figure.pose.pencil > isShown;

const drawWalking = (ink: Ink, scene: Scene) => {
  const stance = stanceOf(scene.figure.stride);
  drawShadow(ink, scene);
  drawWalkingLeg(ink, "farHind", { scene, stance });
  drawTail(ink, scene);
  drawTorso(ink, scene, stance);
  drawWalkingLeg(ink, "farFront", { scene, stance });
  drawWalkingLeg(ink, "nearHind", { scene, stance });
  drawWalkingLeg(ink, "nearFront", { scene, stance });
  drawHead(ink, scene);
};

const drawSitting = (ink: Ink, scene: Scene) => {
  drawShadow(ink, scene);
  drawTail(ink, scene);
  drawTorso(ink, scene, stanceOf(scene.figure.stride));
  drawFoot(ink, "right", scene);
  drawFoot(ink, "left", scene);
  drawArm(ink, "left", scene);
  drawArm(ink, "right", scene);
  drawHead(ink, scene);
  if (scene.figure.pose.log > isShown) {
    drawLog(ink, scene);
    drawTeeth(ink, "Bite", scene);
  }
  drawMagnifier(ink, scene);
  drawTelescope(ink, scene);
  if (isRaised(scene, "left")) {
    drawForearm(ink, "left", scene);
  }
  drawStar(ink, scene);
  drawPencil(ink, scene);
  drawReceiver(ink, scene);
  if (isRaised(scene, "right") || holdsPencil(scene)) {
    drawForearm(ink, "right", scene);
  }
  drawSigns(ink, scene);
  drawChips(ink, scene);
};

export const drawBilly = (ink: Ink, figure: Figure, look: Look) => {
  const scene = { figure, look, space: spaceOf(figure, look) };
  if (figure.stride.crawl > 0.5) {
    drawWalking(ink, scene);
    return;
  }
  drawSitting(ink, scene);
};
