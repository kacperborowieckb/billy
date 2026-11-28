import { Predicate } from "effect";

interface ConfirmedCall {
  readonly confirmationArgument: string | undefined;
  readonly inputSchema: Readonly<Record<string, unknown>> | undefined;
  readonly args: Readonly<Record<string, unknown>>;
  readonly approvedByOwner: boolean;
}

const declaresArgument = (
  inputSchema: ConfirmedCall["inputSchema"],
  argument: string
) => {
  const properties = inputSchema?.["properties"];
  return Predicate.isObject(properties) && Object.hasOwn(properties, argument);
};

export const argumentsWithOwnerConfirmation = ({
  confirmationArgument,
  inputSchema,
  args,
  approvedByOwner,
}: ConfirmedCall): Readonly<Record<string, unknown>> => {
  if (confirmationArgument === undefined) {
    return args;
  }
  const unconfirmed = Object.fromEntries(
    Object.entries(args).filter(([name]) => name !== confirmationArgument)
  );
  return approvedByOwner && declaresArgument(inputSchema, confirmationArgument)
    ? { ...unconfirmed, [confirmationArgument]: true }
    : unconfirmed;
};

export const ownerConfirmationNoteOf = (confirmationArgument: string) =>
  `Code sets ${confirmationArgument} to true when the Owner taps Approve, so leave it out. Do not ask the Owner to confirm in a message first: make the call, and the Approve button is the confirmation.`;
