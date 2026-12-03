import { Data, Effect } from "effect";

export class TraceSelectionInvalid extends Data.TaggedError(
  "TraceSelectionInvalid"
)<{
  readonly reason: string;
}> {
  override get message() {
    return this.reason;
  }
}

export const checkTraceSelection = ({
  traces,
  since,
  last,
}: {
  readonly traces: readonly number[];
  readonly since: string | undefined;
  readonly last: number | undefined;
}) => {
  const listing = since !== undefined || last !== undefined;
  if (traces.length > 0 && listing) {
    return Effect.fail(
      new TraceSelectionInvalid({
        reason: "Use --trace, or --since and --last, not both.",
      })
    );
  }
  return traces.length === 0 && !listing
    ? Effect.fail(
        new TraceSelectionInvalid({
          reason: "Give --trace, --last, or --since.",
        })
      )
    : Effect.void;
};
