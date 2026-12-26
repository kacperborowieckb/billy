import { computerEngine } from "../../src/browser/computer-engine.ts";
import { OwnerIdSchema } from "../../src/owner-id.ts";
import { deskAt } from "../booking-site/booking-desk.ts";
import { testExcludedSite } from "../test-site/test-site.ts";
import { trialEdge } from "../trial-edge.ts";
import type {
  LocalChromeComputer,
  LocalChromeEnv,
} from "./local-chrome-computer.ts";

export { LocalChromeComputer as OwnerComputer } from "./local-chrome-computer.ts";

interface LocalTrialEnv extends LocalChromeEnv {
  readonly TRIAL_KEY: string;
  readonly BOOKING_DESK_URL: string;
  readonly OWNER_COMPUTER: DurableObjectNamespace<LocalChromeComputer>;
}

const trialOwner = OwnerIdSchema.make("trial-owner");

export default trialEdge<LocalTrialEnv>(
  ({ OWNER_COMPUTER }) =>
    computerEngine(OWNER_COMPUTER, trialOwner, [testExcludedSite]),
  ({ BOOKING_DESK_URL }) => deskAt(BOOKING_DESK_URL)
);
