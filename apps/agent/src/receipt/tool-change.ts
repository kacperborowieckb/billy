export type ChangeWords =
  | "new Note"
  | "change to a Note"
  | "change to an Open Loop"
  | "change to the Profile"
  | "change to the time zone"
  | "change to Quiet Hours"
  | "change to the message Budget"
  | "change to the Identity Preset"
  | "change to a mute"
  | "new Schedule"
  | "change to a Schedule"
  | "change in a connected service"
  | "disconnect of a service";

export interface ToolChange {
  readonly words: ChangeWords;
  readonly connection?: string;
}

export type DeclaredChange<Input> =
  | ToolChange
  | ((input: Input) => ToolChange | undefined);

export const changing = (words: ChangeWords): ToolChange => ({ words });

export const changingNothing = (): ToolChange | undefined => undefined;
