import { Schema } from "effect";

import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";

export interface CallOfConnection {
  readonly toolName: string;
  readonly frozenInput: unknown;
}

const CallToConnectionSchema = Schema.Struct({
  toolName: Schema.Literal(callMcpToolToolName),
  frozenInput: Schema.Struct({ connection: Schema.String }),
});

const isCallToConnection = Schema.is(CallToConnectionSchema);

export const connectionIdOf = (call: CallOfConnection): string | undefined =>
  isCallToConnection(call) ? call.frozenInput.connection : undefined;

export const orderedByConnection = <Call extends CallOfConnection>(
  calls: readonly Call[]
): readonly Call[] => {
  const slots: Call[][] = [];
  const slotOfConnection = new Map<string, Call[]>();
  for (const call of calls) {
    const connection = connectionIdOf(call);
    const slot =
      connection === undefined ? undefined : slotOfConnection.get(connection);
    if (slot === undefined) {
      const created = [call];
      slots.push(created);
      if (connection !== undefined) {
        slotOfConnection.set(connection, created);
      }
    } else {
      slot.push(call);
    }
  }
  return slots.flat();
};

export interface ShownCall {
  readonly connectionId: string | undefined;
  readonly line: string;
}

export interface ShownCallGroup {
  readonly header: string | undefined;
  readonly lines: readonly string[];
}

const headerSeparator = " · ";

const connectionNameOf = (line: string) => {
  const end = line.indexOf(": ");
  return end > 0 ? line.slice(0, end) : undefined;
};

const weekdays = "Sun|Mon|Tue|Wed|Thu|Fri|Sat";

const months = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";

const clock = String.raw`\d{2}:\d{2}(?::\d{2})?`;

const zoneLabel = String.raw`[A-Z][A-Za-z_]+(?:/[A-Za-z_+-]+)+|[+-]\d{2}:\d{2}|"[^"]*"`;

const quotedTextOrTimePattern = new RegExp(
  String.raw`"(?:[^"\\]|\\.)*"|(?<date>(?:${weekdays}) \d{1,2} (?:${months}))(?: (?<time>${clock}(?:-${clock})?)(?<label> (?:${zoneLabel}))?)?`,
  "gu"
);

interface PlacedTime {
  readonly date: string;
  readonly hasTimeAndNoLabel: boolean;
}

const placedTimesOf = (line: string): readonly PlacedTime[] =>
  [...line.matchAll(quotedTextOrTimePattern)].flatMap(({ groups }) =>
    groups?.["date"] === undefined
      ? []
      : [
          {
            date: groups["date"],
            hasTimeAndNoLabel:
              groups["time"] !== undefined && groups["label"] === undefined,
          },
        ]
  );

const sharedDateOf = (lines: readonly string[]) => {
  const placed = lines.flatMap(placedTimesOf);
  const [first] = placed;
  return first !== undefined &&
    placed.every(
      ({ date, hasTimeAndNoLabel }) => hasTimeAndNoLabel && date === first.date
    )
    ? first.date
    : undefined;
};

const withoutDates = (line: string) =>
  line.replaceAll(quotedTextOrTimePattern, (match, ...rest: unknown[]) => {
    const groups = rest.at(-1) as Record<string, string | undefined>;
    return groups["date"] === undefined
      ? match
      : match.slice(groups["date"].length + 1);
  });

const nameFromSuffixPattern = (name: string) =>
  new RegExp(
    String.raw` \((?:name|name and time) from ${name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}\)$`,
    "u"
  );

const groupOfRun = (run: readonly ShownCall[]): ShownCallGroup | undefined => {
  const [first] = run;
  const name = first === undefined ? undefined : connectionNameOf(first.line);
  if (
    name === undefined ||
    run.length < 2 ||
    !run.every(({ line }) => line.startsWith(`${name}: `))
  ) {
    return undefined;
  }
  const suffix = nameFromSuffixPattern(name);
  const bodies = run.map(({ line }) =>
    line.slice(name.length + 2).replace(suffix, "")
  );
  const date = sharedDateOf(bodies);
  return {
    header: date === undefined ? name : `${name}${headerSeparator}${date}`,
    lines: date === undefined ? bodies : bodies.map(withoutDates),
  };
};

const runsOf = (calls: readonly ShownCall[]) => {
  const runs: ShownCall[][] = [];
  for (const call of calls) {
    const open = runs.at(-1);
    if (
      open !== undefined &&
      call.connectionId !== undefined &&
      open[0]?.connectionId === call.connectionId
    ) {
      open.push(call);
    } else {
      runs.push([call]);
    }
  }
  return runs;
};

export const connectionGroupsOf = (
  calls: readonly ShownCall[]
): readonly ShownCallGroup[] =>
  runsOf(calls).map(
    (run) =>
      groupOfRun(run) ?? {
        header: undefined,
        lines: run.map(({ line }) => line),
      }
  );
