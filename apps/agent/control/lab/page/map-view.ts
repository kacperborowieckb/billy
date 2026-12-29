import type {
  LabMapCall,
  LabMapOperation,
  LabMapTask,
  LabMapTool,
} from "../../../src/lab/lab-map-values.ts";
import { element, folded, paragraph, textBlock, wordsOf } from "./dom.ts";
import { readFromLab } from "./lab-api.ts";
import type { LabView } from "./view.ts";

const tokensText = (tokens: number) =>
  `about ${tokens.toLocaleString()} tokens`;

const totalTokensOf = (tools: readonly LabMapTool[]) =>
  tools.reduce((total, { estimatedTokens }) => total + estimatedTokens, 0);

const isOnDemand = ({ definition }: LabMapTool) => definition.deferred === true;

const toolsAtStartOf = ({ tools }: LabMapCall) =>
  tools.filter((tool) => !isOnDemand(tool));

const startTokensOf = (call: LabMapCall) =>
  call.systemTokens + totalTokensOf(toolsAtStartOf(call));

const addressOf = ({ name }: LabMapCall) => `#/map/${encodeURIComponent(name)}`;

const rowOf = (task: LabMapTask, call: LabMapCall) =>
  element(
    "tr",
    {},
    element("td", {}, element("a", { href: addressOf(call) }, call.name)),
    element("td", {}, task.task),
    element("td", {}, call.startedBy),
    element("td", { className: "short" }, call.tools.length.toLocaleString()),
    element("td", { className: "short" }, startTokensOf(call).toLocaleString())
  );

const outsideBillyRowOf = ({ task, outsideBilly }: LabMapTask) =>
  outsideBilly === null
    ? []
    : [
        element(
          "tr",
          {},
          element("td", {}, "No call"),
          element("td", {}, task),
          element("td", {}, outsideBilly),
          element("td"),
          element("td")
        ),
      ];

const stateNote = () =>
  paragraph(
    "This is what the code of this checkout gives with its own settings: the default behavior, the web search and the model routes of wrangler.jsonc, and a chat in Telegram. A deployed Instance can have other settings. Reload the page after a change of the code. The messages of a run are not here; open a run to see them.",
    "quiet"
  );

const listElement = (tasks: readonly LabMapTask[]) =>
  element(
    "section",
    {},
    element("h1", {}, "Map of the model calls"),
    stateNote(),
    element(
      "table",
      {},
      element(
        "thead",
        {},
        element(
          "tr",
          {},
          ...[
            "Kind",
            "Model Task",
            "What starts it",
            "Tools",
            "Tokens at the start",
          ].map((title) => element("th", {}, title))
        )
      ),
      element(
        "tbody",
        {},
        ...tasks.flatMap((task) => [
          ...task.calls.map((call) => rowOf(task, call)),
          ...outsideBillyRowOf(task),
        ])
      )
    )
  );

const callClassText = ({
  callClass,
  callClassDependsOnInput,
}: Omit<LabMapOperation, "op">) =>
  callClassDependsOnInput
    ? `${callClass}, and higher for some inputs`
    : callClass;

const tableOf = (rows: readonly (readonly [string, string])[]) =>
  element(
    "table",
    {},
    element(
      "tbody",
      {},
      ...rows.map(([name, text]) =>
        element(
          "tr",
          {},
          element("td", { className: "short" }, name),
          element("td", {}, text)
        )
      )
    )
  );

const operationsElements = ({ operations, absentOperations }: LabMapTool) => [
  ...(operations.length === 0
    ? []
    : [
        paragraph("Operations", "quiet"),
        tableOf(
          operations.map((operation) => [
            operation.op,
            callClassText(operation),
          ])
        ),
      ]),
  ...(absentOperations.length === 0
    ? []
    : [
        paragraph("Operations that it does not have here", "quiet"),
        tableOf(absentOperations.map(({ op, reason }) => [op, reason])),
      ]),
];

const callClassSummaryOf = (tool: LabMapTool) =>
  tool.operations.length === 0
    ? callClassText(tool)
    : tool.operations.map(({ op }) => op).join(", ");

const toolElement = (tool: LabMapTool) => {
  const { name, description, inputSchema } = tool.definition;
  return folded(
    `${name}: ${callClassSummaryOf(tool)}, ${tokensText(tool.estimatedTokens)}`,
    ...operationsElements(tool),
    textBlock(description),
    paragraph("Input fields", "quiet"),
    textBlock(JSON.stringify(inputSchema, undefined, 2))
  );
};

const toolGroup = (title: string, tools: readonly LabMapTool[]) =>
  tools.length === 0
    ? []
    : [
        element(
          "h2",
          {},
          `${title}: ${tools.length}, ${tokensText(totalTokensOf(tools))}`
        ),
        ...tools.map(toolElement),
      ];

const absentToolsElements = ({ absentTools }: LabMapCall) =>
  absentTools.length === 0
    ? []
    : [
        element("h2", {}, `Tools that it does not have: ${absentTools.length}`),
        tableOf(absentTools.map(({ name, reason }) => [name, reason])),
      ];

const callElement = (task: LabMapTask, call: LabMapCall) =>
  element(
    "article",
    {},
    element("p", {}, element("a", { href: "#/map" }, "All kinds")),
    element("h1", {}, call.name),
    paragraph(call.startedBy),
    paragraph(
      `Model Task ${wordsOf(task.task)}. At the start: ${tokensText(startTokensOf(call))}, without the messages.`
    ),
    stateNote(),
    element("h2", {}, `System text: ${tokensText(call.systemTokens)}`),
    textBlock(call.system),
    ...(call.tools.length === 0
      ? [element("h2", {}, "This call has no tools.")]
      : [
          ...toolGroup("Tools at the start", toolsAtStartOf(call)),
          ...toolGroup("Tools on demand", call.tools.filter(isOnDemand)),
        ]),
    ...absentToolsElements(call)
  );

const openMap = async (name: string | undefined) => {
  const { tasks } = await readFromLab<{ tasks: readonly LabMapTask[] }>(
    "/api/map"
  );
  if (name === undefined) {
    return listElement(tasks);
  }
  for (const task of tasks) {
    const call = task.calls.find((kind) => kind.name === name);
    if (call !== undefined) {
      return callElement(task, call);
    }
  }
  throw new Error(`The code of this checkout has no kind "${name}".`);
};

export const mapView: LabView = {
  id: "map",
  title: "Map",
  open: ([name]) => openMap(name),
};
