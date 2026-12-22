import type { BrowsedUrls, ReadUrl } from "../approval/tool-gate.ts";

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

export interface InputBrowsedUrls<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (input: Input) => BrowsedUrls;
}

export const browsedUrlsCheckOf = <Input>(
  browsedUrls: InputBrowsedUrls<Input> | undefined
) =>
  browsedUrls === undefined
    ? {}
    : {
        browsedUrlsOf: (input: unknown) =>
          browsedUrls.isInput(input) ? browsedUrls.of(input) : undefined,
      };
