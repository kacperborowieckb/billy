import { Schema } from "effect";

export interface ResultSources {
  readonly callKey: string;
  readonly sourcesOf: (input: unknown, output: unknown) => readonly string[];
  readonly ownAccountsOf: (
    input: unknown,
    output: unknown
  ) => readonly string[];
}

interface ResultSourcesDeclaration<Input> {
  readonly callKey: string;
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly sourcesOf: (input: Input, output: unknown) => readonly string[];
  readonly ownAccountsOf?: (input: Input) => readonly string[];
}

export const resultSources = <Input>({
  callKey,
  inputSchema,
  sourcesOf,
  ownAccountsOf = () => [],
}: ResultSourcesDeclaration<Input>): ResultSources => {
  const isInput = Schema.is(inputSchema);
  return {
    callKey,
    sourcesOf: (input, output) =>
      isInput(input) ? sourcesOf(input, output) : [],
    ownAccountsOf: (input) => (isInput(input) ? ownAccountsOf(input) : []),
  };
};
