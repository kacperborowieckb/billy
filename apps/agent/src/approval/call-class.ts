export const callClasses = [
  "Read",
  "Undoable",
  "Lasting",
  "AlwaysAsk",
  "Blocked",
] as const;

export type CallClass = (typeof callClasses)[number];

const rankOf = (callClass: CallClass) => callClasses.indexOf(callClass);

export const higherCallClass = (
  declared: CallClass,
  ofInput: CallClass
): CallClass => (rankOf(ofInput) > rankOf(declared) ? ofInput : declared);

export type OwnerTap = "BeforeEveryRun" | "InTheRun" | "UnlessInOwnerWords";

export interface CallClassified {
  readonly callClass: CallClass;
  readonly callClassOf: (input: unknown) => CallClass;
  readonly ownerTapOf: (input: unknown) => OwnerTap | undefined;
  readonly readsForEveryInput: boolean;
  readonly callClassDependsOnInput: boolean;
}

export interface InputCallClass<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => CallClass;
}

export interface InputOwnerTap<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => OwnerTap | undefined;
}

export interface CallClassDeclaration<Input> {
  readonly callClass: CallClass;
  readonly callClassOfInput?: InputCallClass<Input> | undefined;
  readonly ownerTap?: OwnerTap | undefined;
  readonly ownerTapOfInput?: InputOwnerTap<Input> | undefined;
}

export const callClassified = <Input>({
  callClass,
  callClassOfInput,
  ownerTap,
  ownerTapOfInput,
}: CallClassDeclaration<Input>): CallClassified => {
  const callClassOf = (input: unknown) =>
    callClassOfInput !== undefined && callClassOfInput.isInput(input)
      ? higherCallClass(callClass, callClassOfInput.of(input))
      : callClass;
  const declaredTapOf = (input: unknown) =>
    ownerTapOfInput !== undefined && ownerTapOfInput.isInput(input)
      ? ownerTapOfInput.of(input)
      : ownerTap;
  return {
    callClass,
    callClassOf,
    ownerTapOf: (input) =>
      declaredTapOf(input) ??
      (callClassOf(input) === "AlwaysAsk" ? "BeforeEveryRun" : undefined),
    readsForEveryInput:
      (callClass === "Read" || ownerTap === "InTheRun") &&
      callClassOfInput === undefined,
    callClassDependsOnInput: callClassOfInput !== undefined,
  };
};

type ClassifiedCall = Pick<CallClassified, "callClassOf" | "ownerTapOf">;

export const changesNothing = (tool: ClassifiedCall, input: unknown) =>
  tool.callClassOf(input) === "Read" || tool.ownerTapOf(input) === "InTheRun";

export const changesWithoutTap = (tool: ClassifiedCall, input: unknown) =>
  !changesNothing(tool, input) &&
  tool.callClassOf(input) !== "Blocked" &&
  tool.ownerTapOf(input) !== "BeforeEveryRun";
