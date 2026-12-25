type Leaf = readonly [key: string, value: unknown];

const quotedText =
  /(?<quote>["'`])(?<text>(?:(?!\k<quote>|\\|\$\{).)*)\k<quote>/gu;

const digitOutsideName = /(?<![\p{L}\p{M}\p{N}])\p{N}/u;

const recordId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

const typedNumber =
  /(?:(?<=[{,\s])(?<field>[\p{L}_$][\p{L}\p{N}_$]*)\s*:|const\s+(?<constant>[\p{L}_$][\p{L}\p{N}_$]*)\s*=)\s*(?<number>-?\d+(?:\.\d+)?)\s*(?=[,;}\n])/gu;

export const leavesOf = (value: unknown, key = ""): readonly Leaf[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item) => leavesOf(item, key));
  }
  return typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([name, item]) => leavesOf(item, name))
    : [[key, value]];
};

const typedTextsIn = (script: string) =>
  new Set(
    [...script.matchAll(quotedText)]
      .map(({ groups }) => groups?.["text"] ?? "")
      .filter((text) => digitOutsideName.test(text) && !recordId.test(text))
  );

const counterStarts: ReadonlySet<number> = new Set([0, 1]);

const numberKeyOf = (key: string, number: number) => `${key}=${number}`;

const typedNumbersIn = (script: string) =>
  new Set(
    [...script.matchAll(typedNumber)]
      .map(({ groups }) => ({
        key: groups?.["field"] ?? groups?.["constant"] ?? "",
        number: Number(groups?.["number"]),
      }))
      .filter(({ number }) => !counterStarts.has(number))
      .map(({ key, number }) => numberKeyOf(key, number))
  );

const typedDay =
  /(?<iso>\d{4}-\d{2}-\d{2})|(?:Date\.UTC|new\s+Date)\(\s*(?<year>\d{4})\s*,\s*(?<monthIndex>\d{1,2})\s*,\s*(?<day>\d{1,2})/gu;

const sentinelYear = "9999";

const twoDigits = (number: number) => String(number).padStart(2, "0");

export const futureDaysTypedIn = (
  script: string,
  today: string
): readonly string[] => [
  ...new Set(
    [...script.matchAll(typedDay)]
      .map(
        ({ groups }) =>
          groups?.["iso"] ??
          `${groups?.["year"]}-${twoDigits(Number(groups?.["monthIndex"]) + 1)}-${twoDigits(Number(groups?.["day"]))}`
      )
      .filter((day) => day > today && !day.startsWith(sentinelYear))
  ),
];

export const typedValuesOfScript = (
  script: string,
  data: unknown
): readonly string[] => {
  const texts = typedTextsIn(script);
  const numbers = typedNumbersIn(script);
  return [
    ...new Set(
      leavesOf(data).flatMap(([key, value]) => {
        if (typeof value === "string" && texts.has(value)) {
          return [value];
        }
        return typeof value === "number" && numbers.has(numberKeyOf(key, value))
          ? [String(value)]
          : [];
      })
    ),
  ];
};
