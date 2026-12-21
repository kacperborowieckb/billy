import "./ripples";
import { startBillys } from "../billy/billy";
import { startMasthead } from "./masthead";
import { startNight } from "./night";
import { startParallaxFallback } from "./parallax";
import { startReveals } from "./reveal";

startMasthead();
startParallaxFallback();
startBillys();
startNight();
startReveals();

if (document.querySelector("[data-journey]")) {
  import("../world/world");
}

if (window.location.hash) {
  document.querySelector(window.location.hash)?.scrollIntoView();
}
