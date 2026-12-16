import "./ripples";
import { startBillys } from "../billy/billy";
import { startExplorer } from "./explorer";
import { startGather } from "./gather";
import { startHero } from "./hero";
import { startKeeps } from "./keeps";
import { startMasthead } from "./masthead";
import { startNight } from "./night";
import { startParallaxFallback } from "./parallax";
import { startReveals } from "./reveal";
import { startSelfHost } from "./self-host";
import { startYes } from "./yes";

startMasthead();
startParallaxFallback();
startBillys();
startHero();
startGather();
startKeeps();
startExplorer();
startYes();
startSelfHost();
startNight();
startReveals();

if (window.location.hash) {
  document.querySelector(window.location.hash)?.scrollIntoView();
}
