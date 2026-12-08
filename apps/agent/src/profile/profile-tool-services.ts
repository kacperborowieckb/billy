import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { Profile, ProfileLimits } from "./profile.ts";

export interface ProfileToolServices {
  readonly profile: Profile["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
  readonly limits: ProfileLimits;
  readonly undos: ChangeUndos["Service"];
}
