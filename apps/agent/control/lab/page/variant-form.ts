import type { Moment } from "../../../src/lab/lab-run-schema.ts";
import type {
  NamedModel,
  TryModels,
  Variant,
} from "../../../src/lab/try-schema.ts";
import {
  button,
  element,
  foldedUntilOpened,
  labelled,
  paragraph,
  unfolded,
} from "./dom.ts";

type Tool = NonNullable<Moment["toolDefinitions"]["content"]>[number];

type Effort = NonNullable<Variant["reasoningEffort"]>;

const efforts: readonly Effort[] = ["none", "low", "medium", "high"];

interface ToolFields {
  readonly element: HTMLElement;
  readonly isRemoved: () => boolean;
  readonly tool: () => Tool;
}

export interface VariantForm {
  readonly element: HTMLElement;
  readonly variant: () => Variant;
  readonly namedModels: () => readonly NamedModel[];
}

const textArea = (value: string, rows: number) => {
  const area = element("textarea");
  area.value = value;
  area.rows = rows;
  area.spellcheck = false;
  return area;
};

const inputOf = (type: string, value = "") => {
  const input = element("input");
  input.type = type;
  input.value = value;
  return input;
};

const checkbox = (isChecked: boolean) => {
  const box = inputOf("checkbox");
  box.checked = isChecked;
  return box;
};

const selectOf = (
  options: readonly (readonly [string, string])[],
  value: string
) => {
  const select = element("select");
  select.append(
    ...options.map(([title, optionValue]) => new Option(title, optionValue))
  );
  select.value = value;
  return select;
};

const schemaOf = (name: string, text: string): Tool["inputSchema"] => {
  try {
    return JSON.parse(text) as Tool["inputSchema"];
  } catch {
    throw new Error(`The input fields of the tool ${name} are not valid JSON.`);
  }
};

const readableSchema = ({ inputSchema }: Tool) =>
  JSON.stringify(inputSchema, undefined, 2);

const toolFields = (start: Tool, onRemovedChange: () => void): ToolFields => {
  const description = textArea(start.description, 6);
  const schema = textArea(readableSchema(start), 10);
  const onDemand = checkbox(start.deferred === true);
  const removed = checkbox(false);
  removed.addEventListener("change", onRemovedChange);
  return {
    element: element(
      "div",
      {},
      element(
        "div",
        { className: "fields" },
        labelled("Remove this tool", removed),
        labelled("Loads on demand", onDemand)
      ),
      labelled("Description", description),
      labelled("Input fields (JSON Schema)", schema)
    ),
    isRemoved: () => removed.checked,
    tool: () => ({
      type: "function",
      name: start.name,
      description: description.value,
      inputSchema: schemaOf(start.name, schema.value),
      ...(onDemand.checked ? { deferred: true as const } : {}),
    }),
  };
};

const isSameTool = (one: Tool, other: Tool) =>
  one.description === other.description &&
  one.deferred === other.deferred &&
  JSON.stringify(one.inputSchema) === JSON.stringify(other.inputSchema);

const toolsPart = (sent: readonly Tool[], start: Variant | null) => {
  const opened = new Map<string, ToolFields>();
  const added = new Map<string, ToolFields>();
  const changedAtStart = new Map(
    start?.changedTools.map((tool) => [tool.name, tool])
  );
  const removedAtStart = new Set(start?.removedTools);
  const addedList = element("div");

  const foldOf = (tool: Tool) => {
    const { name, deferred } = tool;
    const fold = foldedUntilOpened(
      `${name}${deferred === true ? " (loads on demand)" : ""}`,
      () => {
        const fields = toolFields(changedAtStart.get(name) ?? tool, () =>
          fold.classList.toggle("removed", fields.isRemoved())
        );
        opened.set(name, fields);
        return fields.element;
      }
    );
    fold.open = changedAtStart.has(name);
    return fold;
  };

  const addTool = (tool: Tool) => {
    const fields = toolFields(tool, () => {
      added.delete(tool.name);
      place.remove();
    });
    const place = unfolded(`${tool.name} (added)`, fields.element);
    added.set(tool.name, fields);
    addedList.append(place);
  };
  for (const tool of start?.addedTools ?? []) {
    addTool(tool);
  }

  const newName = inputOf("text");
  const removedNames = element("p", { className: "quiet" });
  if (removedAtStart.size > 0) {
    removedNames.textContent = `Removed by the kept Variant: ${[...removedAtStart].join(", ")}`;
  }

  return {
    element: unfolded(
      `Tools: ${sent.length}. Open one to change it.`,
      ...sent.map(foldOf),
      removedNames,
      addedList,
      element(
        "div",
        { className: "fields" },
        labelled("Name of a new tool", newName),
        button("Add the tool", () => {
          const name = newName.value.trim();
          if (name === "" || added.has(name)) {
            throw new Error("Give the new tool its own name.");
          }
          addTool({
            type: "function",
            name,
            description: "",
            inputSchema: { type: "object", properties: {} },
          });
          newName.value = "";
        })
      )
    ),
    changes: (): Pick<
      Variant,
      "changedTools" | "addedTools" | "removedTools"
    > => {
      const removedNow = sent
        .map(({ name }) => name)
        .filter(
          (name) => opened.get(name)?.isRemoved() ?? removedAtStart.has(name)
        );
      return {
        changedTools: sent.flatMap((tool) => {
          const changed =
            opened.get(tool.name)?.tool() ?? changedAtStart.get(tool.name);
          return changed === undefined ||
            removedNow.includes(tool.name) ||
            isSameTool(changed, tool)
            ? []
            : [changed];
        }),
        addedTools: [...added.values()].map(({ tool }) => tool()),
        removedTools: removedNow,
      };
    },
  };
};

const modelPart = (
  { modelId, reasoningEffort }: Moment,
  { configured }: TryModels,
  start: Variant | null
) => {
  const known = [
    ...new Set([
      modelId,
      ...configured,
      ...(start?.modelId ? [start.modelId] : []),
    ]),
  ];
  const model = selectOf(
    known.map((id) => [id === modelId ? `${id} (as sent)` : id, id]),
    start?.modelId ?? modelId
  );
  const effort = selectOf(
    [
      [`${reasoningEffort ?? "not kept"} (as sent)`, ""],
      ...efforts.map((name) => [name, name] as const),
    ],
    start?.reasoningEffort ?? ""
  );
  const named: NamedModel[] = [];
  const id = inputOf("text");
  id.placeholder = "anthropic/claude-...";
  const inputPrice = inputOf("number");
  const outputPrice = inputOf("number");
  return {
    element: element(
      "div",
      {},
      element(
        "div",
        { className: "fields" },
        labelled("Model", model),
        labelled("Reasoning effort", effort)
      ),
      foldedUntilOpened("Another model", () =>
        element(
          "div",
          { className: "fields" },
          labelled("Model id", id),
          labelled("USD for 1 million input tokens", inputPrice),
          labelled("USD for 1 million output tokens", outputPrice),
          button("Use this model", () => {
            const name = id.value.trim();
            if (
              name === "" ||
              inputPrice.value === "" ||
              outputPrice.value === ""
            ) {
              throw new Error("Give the model id and both prices.");
            }
            named.unshift({
              id: name,
              inputUsdPerMillion: Number(inputPrice.value),
              outputUsdPerMillion: Number(outputPrice.value),
            });
            if (![...model.options].some(({ value }) => value === name)) {
              model.append(new Option(name, name));
            }
            model.value = name;
          })
        )
      )
    ),
    changes: (): Pick<Variant, "modelId" | "reasoningEffort"> => ({
      modelId: model.value === modelId ? null : model.value,
      reasoningEffort:
        efforts.find(
          (name) => name === effort.value && name !== reasoningEffort
        ) ?? null,
    }),
    named: () => [...named],
  };
};

export const variantForm = (
  moment: Moment,
  models: TryModels,
  start: Variant | null
): VariantForm => {
  const sentSystem = moment.system.content ?? "";
  const system = textArea(start?.system ?? sentSystem, 20);
  const model = modelPart(moment, models, start);
  const tools = toolsPart(moment.toolDefinitions.content ?? [], start);
  return {
    element: element(
      "section",
      {},
      element("h2", {}, "Variant"),
      paragraph(
        "Change what you want to try. The rest stays as sent.",
        "quiet"
      ),
      model.element,
      unfolded("System text", system),
      tools.element
    ),
    variant: () => ({
      system: system.value === sentSystem ? null : system.value,
      ...tools.changes(),
      ...model.changes(),
    }),
    namedModels: model.named,
  };
};
