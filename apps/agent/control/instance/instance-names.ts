import { Schema } from "effect";
import { Flag } from "effect/cli";

export const longestName = 40;

const InstanceNameSchema = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u, {
      message:
        "Use lowercase letters, digits, and hyphens for the name of an Instance.",
    }),
    Schema.isMaxLength(longestName)
  )
);

export const defaultInstanceName = "billy";

export const nameFromBeforeSetup = "assistant";

export const instanceNameFlag = Flag.String("name").pipe(
  Flag.withSchema(InstanceNameSchema),
  Flag.withDescription(
    "The name of the Instance, which is the start of the name of each of its resources."
  ),
  Flag.withDefault(defaultInstanceName)
);

export const instanceNamesOf = (instance: string) => {
  const worker = `${instance}-agent`;
  const containerApplication = `${worker}-ownercomputer`;
  return {
    instance,
    worker,
    workflow: `${instance}-background-job`,
    database: `${instance}-directory`,
    bucket: `${instance}-files`,
    containerApplication,
    imageRepository: `${containerApplication}-chrome`,
  };
};

export type InstanceNames = ReturnType<typeof instanceNamesOf>;
