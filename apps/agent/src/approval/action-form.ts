import type { AgentTool } from "../model-gateway/agent-tool.ts";

interface SchemaNode {
  readonly type?: unknown;
  readonly title?: string | undefined;
  readonly enum?: readonly unknown[] | undefined;
  readonly anyOf?: readonly SchemaNode[] | undefined;
  readonly items?: SchemaNode | undefined;
  readonly properties?: Readonly<Record<string, SchemaNode>> | undefined;
  readonly required?: readonly string[] | undefined;
}

const unionSeparator = " | ";

const anyForm = "any";

const unionOf = (forms: readonly string[]) =>
  [...new Set(forms)].join(unionSeparator);

const itemFormOf = (items: SchemaNode | undefined) => {
  const form = items === undefined ? anyForm : schemaFormOf(items);
  return form.includes(unionSeparator) ? `(${form})[]` : `${form}[]`;
};

const objectFormOf = ({ properties, required = [] }: SchemaNode): string => {
  if (properties === undefined) {
    return "object";
  }
  const fields = Object.entries(properties).map(
    ([name, field]) =>
      `${name}${required.includes(name) ? "" : "?"}: ${schemaFormOf(field)}`
  );
  return `{${fields.join(", ")}}`;
};

const typedFormOf = (schema: SchemaNode): string => {
  if (schema.type === "object") {
    return objectFormOf(schema);
  }
  if (schema.type === "array") {
    return itemFormOf(schema.items);
  }
  const type = typeof schema.type === "string" ? schema.type : anyForm;
  return schema.title === undefined ? type : `${type} as ${schema.title}`;
};

const schemaFormOf = (schema: SchemaNode): string => {
  if (schema.anyOf !== undefined) {
    return unionOf(schema.anyOf.map(schemaFormOf));
  }
  if (schema.enum !== undefined) {
    return unionOf(schema.enum.map((value) => JSON.stringify(value)));
  }
  return typedFormOf(schema);
};

const firstSentenceOf = (text: string) => {
  const [sentence = text] = text.split(/(?<=\.)\s/u);
  return sentence;
};

export const inputFormOf = async (tool: AgentTool) => {
  const schema = (await tool.inputJsonSchema()) as SchemaNode;
  return schemaFormOf(schema);
};

export const actionFormOf = async ([toolName, tool]: [string, AgentTool]) =>
  `${toolName}: ${firstSentenceOf(tool.description)}\ninput ${await inputFormOf(tool)}`;
