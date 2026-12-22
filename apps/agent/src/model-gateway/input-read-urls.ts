import type { BrowseRequest } from "../approval/browse-request.ts";
import type { ReadUrl } from "../approval/tool-gate.ts";

export interface InputReadUrl<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => ReadUrl;
}

export const readUrlOfInput =
  <Input>(readUrl: InputReadUrl<Input> | undefined) =>
  (input: unknown) =>
    readUrl !== undefined && readUrl.isInput(input)
      ? readUrl.of(input)
      : undefined;

export interface InputBrowseRequest<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => BrowseRequest;
}

export const browseRequestCheckOf = <Input>(
  browseRequest: InputBrowseRequest<Input> | undefined
) =>
  browseRequest === undefined
    ? {}
    : {
        browseRequestOf: (input: unknown) =>
          browseRequest.isInput(input) ? browseRequest.of(input) : undefined,
      };
