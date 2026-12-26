import { deskOf } from "./booking-site/booking-desk.ts";
import { BookingSite } from "./booking-site/booking-site.ts";
import { fakeBrowserEngine } from "./test-site/fake-browser-engine.ts";
import { trialEdge } from "./trial-edge.ts";

const bookingSite = new BookingSite();

export default trialEdge<{ readonly TRIAL_KEY: string }>(
  () => fakeBrowserEngine([], bookingSite),
  () => deskOf(bookingSite)
);
