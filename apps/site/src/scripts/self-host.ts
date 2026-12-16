import { paintings } from "../landscape/paintings";
import { startFlight } from "./flight";
import { bringToLife } from "./scenery";

export const startSelfHost = () => {
  const home = document.querySelector<HTMLElement>("[data-home]");
  if (home) {
    bringToLife(home, { paintings: [paintings.cabin] });
    const billy = home.querySelector<HTMLElement>("[data-billy]");
    if (billy) {
      startFlight(billy, home);
    }
  }
};
