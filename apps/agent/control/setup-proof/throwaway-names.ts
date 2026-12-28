import { randomBytes } from "node:crypto";

import { Data, Effect } from "effect";

import { longestName } from "../instance/instance-names.ts";

export const throwawayPrefix = "billy-test-";

const throwawayPattern = /^billy-test-[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export class NotAThrowawayName extends Data.TaggedError("NotAThrowawayName")<{
  readonly message: string;
}> {}

export const newThrowawayName = () =>
  `${throwawayPrefix}${randomBytes(3).toString("hex")}`;

export const checkThrowawayName = (name: string) =>
  throwawayPattern.test(name) && name.length <= longestName
    ? Effect.succeed(name)
    : Effect.fail(
        new NotAThrowawayName({
          message: `The name ${name} is not a throwaway name. The proof makes and deletes resources, so the name must start with ${throwawayPrefix}, use lowercase letters, digits, and hyphens, and have at most ${longestName} characters. Nothing was changed.`,
        })
      );

export const standInNameOf = (instance: string) => `${instance}-stand-in`;
