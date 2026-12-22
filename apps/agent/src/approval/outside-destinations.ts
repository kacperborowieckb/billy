import { isOwnAccount } from "./own-accounts.ts";

interface OutsideReads {
  readonly sourceConnections: readonly string[];
  readonly ownAccountsRead: readonly string[];
}

interface OutsideCall extends OutsideReads {
  readonly tool: {
    readonly outsideDestinationsOf: (input: unknown) => readonly string[];
  };
  readonly input: unknown;
  readonly readOutsideText: boolean;
}

const isOpenSource = (
  destination: string,
  { sourceConnections, ownAccountsRead }: OutsideReads
) =>
  sourceConnections.includes(destination) &&
  (isOwnAccount(destination) || ownAccountsRead.length === 0);

export const sendsOutsideTextElsewhere = (call: OutsideCall) =>
  call.readOutsideText &&
  call.tool
    .outsideDestinationsOf(call.input)
    .some((destination) => !isOpenSource(destination, call));

const followsReadOfAnotherSource = (
  destination: string,
  { sourceConnections, ownAccountsRead }: OutsideReads
) =>
  [...sourceConnections, ...ownAccountsRead].some(
    (source) => source !== destination
  );

export const reachesOnlyOwnAccountsAfterAnotherSource = (call: OutsideCall) =>
  call.tool
    .outsideDestinationsOf(call.input)
    .every(
      (destination) =>
        isOwnAccount(destination) &&
        followsReadOfAnotherSource(destination, call)
    );

export const mayReadDestinations = (call: OutsideCall) =>
  !sendsOutsideTextElsewhere(call) ||
  reachesOnlyOwnAccountsAfterAnotherSource(call);

export const readOnlyThePublicWeb = ({
  sourceConnections,
  ownAccountsRead,
}: OutsideReads) =>
  ownAccountsRead.length === 0 &&
  sourceConnections.length > 0 &&
  !sourceConnections.some(isOwnAccount);
