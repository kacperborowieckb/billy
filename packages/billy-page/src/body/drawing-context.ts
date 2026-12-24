import type {
  PageProblem,
  PageProblemKind,
  SourceData,
} from "../page-drawing.ts";
import type { OwnerFormat, ValueFormat } from "./format-value.ts";
import { formatValue, noValueText, valueFormatOf } from "./format-value.ts";
import type { PageMemory } from "./page-memory.ts";
import type { Scope } from "./scope.ts";
import { lookUp } from "./scope.ts";

export interface DrawingContext {
  readonly scope: Scope;
  readonly owner: OwnerFormat;
  readonly memory: PageMemory;
  readonly report: (problem: PageProblem) => void;
}

export const withNames = (
  context: DrawingContext,
  names: Scope
): DrawingContext => ({ ...context, scope: { ...context.scope, ...names } });

export const readData = (
  { scope, report }: DrawingContext,
  path: string
): SourceData => {
  const result = lookUp(scope, path);
  if (!result.found) {
    report({ kind: "unknown_value", at: path });
    return null;
  }
  return result.data;
};

export const showData = (
  { owner, report }: DrawingContext,
  data: SourceData,
  { format, at }: { format: ValueFormat | undefined; at: string }
) => {
  const text = formatValue(data, format, owner);
  if (text === undefined) {
    report({ kind: "wrong_type", at });
    return noValueText;
  }
  return text;
};

export const readList = (
  context: DrawingContext,
  path: string
): readonly SourceData[] => {
  const data = readData(context, path);
  if (Array.isArray(data)) {
    return data;
  }
  if (data !== null) {
    context.report({ kind: "wrong_type", at: path });
  }
  return [];
};

export const readNumber = (context: DrawingContext, path: string) => {
  const data = readData(context, path);
  if (typeof data === "number") {
    return data;
  }
  if (data !== null) {
    context.report({ kind: "wrong_type", at: path });
  }
  return null;
};

const partName = (part: Element) => part.localName;

export const reportPart = (
  { report }: DrawingContext,
  part: Element,
  kind: PageProblemKind
) => report({ kind, at: partName(part) });

export const nameOfPart = (
  context: DrawingContext,
  part: Element,
  attribute = "label"
) => {
  const name = part.getAttribute(attribute)?.trim() ?? "";
  if (name === "") {
    reportPart(context, part, "missing_name");
  }
  return name;
};

export const pathOfPart = (part: Element) => part.getAttribute("of") ?? "";

export const formatOfPart = (context: DrawingContext, part: Element) => {
  const name = part.getAttribute("format");
  const format = valueFormatOf(name);
  if (name !== null && format === undefined) {
    context.report({ kind: "wrong_type", at: `format ${name}` });
  }
  return format;
};
