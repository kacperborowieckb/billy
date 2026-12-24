import { Schema } from "effect";

import { changeOfDeclared } from "../receipt/tool-change.ts";
import type { ChangeResult, DeclaredChange } from "../receipt/tool-change.ts";

export interface RecordedChangeDeclarations<Input> {
  readonly isHousekeeping?: (input: Input) => boolean;
  readonly changeResultOf?: (output: unknown) => ChangeResult;
}

export const changeReportOf = <Input>({
  inputSchema,
  change,
  isHousekeeping,
  changeResultOf,
}: RecordedChangeDeclarations<Input> & {
  readonly inputSchema: Schema.Codec<Input, unknown>;
  readonly change?: DeclaredChange<Input> | undefined;
}) => ({
  ...(change === undefined
    ? {}
    : { changeOf: changeOfDeclared(change, Schema.is(inputSchema)) }),
  ...(isHousekeeping === undefined
    ? {}
    : {
        isHousekeeping: (input: unknown) =>
          Schema.is(inputSchema)(input) && isHousekeeping(input),
      }),
  ...(changeResultOf === undefined ? {} : { changeResultOf }),
});
