import { paintings } from "../landscape/paintings";
import { bringToLife } from "./scenery";

export const startSelfHost = () => {
  const home = document.querySelector<HTMLElement>("[data-home]");
  if (home) {
    bringToLife(home, { paintings: [paintings.cabin] });
  }
};
