import { startBillys } from "../billy/billy";
import { startMasthead } from "../scripts/masthead";
import { startNight } from "../scripts/night";
import { find, findAll } from "../world/scenes";
import { createFlow } from "./flow";
import { startShow } from "./show";

const open = find("[data-open]");
const picks = findAll("[data-pick]");
const tells = findAll("[data-tell]");

startMasthead();
startBillys();
startNight();

const flowTo = createFlow(find("[data-source]"));

const play = startShow({
  host: open,
  phone: find(".phone", open),
  onTalk(index) {
    flowTo(index);
    for (const [order, button] of picks.entries()) {
      button.classList.toggle("is-on", order === index);
      button.setAttribute("aria-pressed", String(order === index));
    }
    for (const [order, tell] of tells.entries()) {
      tell.classList.toggle("is-on", order === index);
    }
  },
});

for (const [index, button] of picks.entries()) {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    play(index);
  });
  button.addEventListener("keydown", (event) => {
    if (event.key === " ") {
      event.preventDefault();
      play(index);
    }
  });
}
