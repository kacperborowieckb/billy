import type { CallClass } from "../approval/call-class.ts";
import type { GatedTool } from "../approval/tool-gate.ts";

export interface InputOutsideWriteClass<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => CallClass;
}

export interface CallClassDefinitions<Input> {
  readonly cannotBeUndone?: true;
  readonly alwaysAsks?: true;
  readonly outsideWriteClass?: InputOutsideWriteClass<Input>;
}

type CallClassDeclarations = Pick<
  GatedTool,
  "cannotBeUndone" | "alwaysAsks" | "outsideWriteClassOf"
>;

export const callClassDeclarationsOf = <Input>({
  cannotBeUndone,
  alwaysAsks,
  outsideWriteClass,
}: CallClassDefinitions<Input>): CallClassDeclarations => ({
  ...(cannotBeUndone === true ? { cannotBeUndone } : {}),
  ...(alwaysAsks === true ? { alwaysAsks } : {}),
  ...(outsideWriteClass === undefined
    ? {}
    : {
        outsideWriteClassOf: (input: unknown) =>
          outsideWriteClass.isInput(input)
            ? outsideWriteClass.of(input)
            : undefined,
      }),
});
