import { RpcTarget } from "cloudflare:workers";
import { Effect, Option } from "effect";

import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { announceTimeZone, assumeTimeZone } from "../time/assumed-time-zone.ts";
import type { AssumingBehavior } from "../time/assumed-time-zone.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import type {
  AgentWork,
  PersonalAgentServices,
} from "./personal-agent-layer.ts";

interface TimeZoneHost {
  readonly behavior: AssumingBehavior;
  readonly run: <Value>(
    work: Effect.Effect<Value, unknown, PersonalAgentServices>
  ) => Promise<Value>;
  readonly runInBackground: (work: AgentWork) => void;
}

export class TimeZonePort extends RpcTarget {
  private readonly host: TimeZoneHost;

  constructor(host: TimeZoneHost) {
    super();
    this.host = host;
  }

  async stored(): Promise<string | undefined> {
    const timeZone = await this.host.run(
      OwnerPreferences.pipe(Effect.flatMap((stored) => stored.timeZone))
    );
    return Option.getOrUndefined(timeZone);
  }

  async guess(name: string): Promise<void> {
    await this.host.run(assumeTimeZone(this.host.behavior, name, "guess"));
  }

  async followConnection(name: string): Promise<void> {
    const moved = await this.host.run(
      assumeTimeZone(this.host.behavior, name, "connection")
    );
    if (Option.isSome(moved)) {
      this.host.runInBackground(
        announceTimeZone(moved.value).pipe(inPrimaryChannel)
      );
    }
  }
}
