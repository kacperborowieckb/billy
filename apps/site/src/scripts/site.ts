import { startExplorer } from "./explorer";
import { startHero } from "./hero";
import { startKeeps } from "./keeps";
import { startParallaxFallback } from "./parallax";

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
startKeeps();
startExplorer();
