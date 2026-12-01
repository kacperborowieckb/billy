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
}

export type DeclaredChange<Input> =
  | (ToolChange & { readonly reads?: (input: Input) => boolean })
  | ((input: Input) => ToolChange | undefined);

export const changing = (words: ChangeWords): ToolChange => ({ words });

export const changingNothing = (): ToolChange | undefined => undefined;

export interface ChangeReport {
  readonly changeOf: (input: unknown) => ToolChange | undefined;
  readonly reportsNotRun: (output: unknown) => boolean;
}

export const changeReportOf = ({
  changeOf = changingNothing,
  reportsNotRun = () => false,
}: Partial<ChangeReport>): ChangeReport => ({ changeOf, reportsNotRun });

export const changeOfDeclared =
  <Input>(
    declared: DeclaredChange<Input>,
    isInput: (value: unknown) => value is Input
  ) =>
  (input: unknown): ToolChange | undefined => {
    if (typeof declared === "function") {
      return isInput(input) ? declared(input) : undefined;
    }
    const { words, reads } = declared;
    return reads !== undefined && isInput(input) && reads(input)
      ? undefined
      : { words };
  };
