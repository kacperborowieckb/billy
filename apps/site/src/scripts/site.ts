import "./playful";
import { startExplorer } from "./explorer";
import { startHero } from "./hero";
import { startKeeps } from "./keeps";
import { startParallaxFallback } from "./parallax";
import { whenActive } from "./watch";

// The header turns into a material once the page scrolls under it.
const masthead = document.querySelector<HTMLElement>("[data-masthead]");
if (masthead) {
  const update = () =>
    masthead.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", update, { passive: true });
  update();
}

startParallaxFallback();
startHero();
const footer = document.querySelector<HTMLElement>("footer.night");
if (footer) {
  whenActive(footer);
}
startKeeps();
startExplorer();
