import { Option } from "effect";

import { ownWorkModeOfOfferId } from "../channels/undo-offer.ts";
import type { Event } from "../event.ts";
import type { OwnWorkMode } from "./own-work-state.ts";
import { pauseCommand, resumeCommand } from "./own-work-text.ts";

const modeOfCommand: ReadonlyMap<string, OwnWorkMode> = new Map([
  [pauseCommand, "paused"],
  [resumeCommand, "on"],
]);

const botNameSuffix = /@\w+$/u;

export const ownWorkModeOfCommand = (
  event: Event
): Option.Option<OwnWorkMode> =>
  event._tag === "OwnerMessage" &&
  event.forwardOrigin === undefined &&
  event.fileRefusal === undefined
    ? Option.fromNullishOr(
        modeOfCommand.get(
          event.text.trim().toLowerCase().replace(botNameSuffix, "")
        )
      )
    : Option.none();

export const ownWorkModeAskedBy = (event: Event): Option.Option<OwnWorkMode> =>
  event._tag === "UndoPressed"
    ? ownWorkModeOfOfferId(event.receiptItemId)
    : ownWorkModeOfCommand(event);
