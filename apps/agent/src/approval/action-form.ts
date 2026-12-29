import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { operationText } from "../run-tools/operation-names.ts";

interface SchemaNode {
  readonly type?: unknown;
  readonly title?: string | undefined;
  readonly enum?: readonly unknown[] | undefined;
  readonly anyOf?: readonly SchemaDefinition[] | undefined;
  readonly items?: SchemaDefinition | readonly SchemaDefinition[] | undefined;
  readonly properties?: Readonly<Record<string, SchemaDefinition>> | undefined;
  readonly required?: readonly string[] | undefined;
}

type SchemaDefinition = SchemaNode | boolean;

const unionSeparator = " | ";

const anyForm = "any";

const unionOf = (forms: readonly string[]) =>
  [...new Set(forms)].join(unionSeparator);

const isTuple = (
  items: SchemaNode["items"]
): items is readonly SchemaDefinition[] => Array.isArray(items);

const itemFormOf = (items: SchemaNode["items"]) => {
  const form =
    items === undefined || isTuple(items) ? anyForm : schemaFormOf(items);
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

const schemaFormOf = (schema: SchemaDefinition): string => {
  if (typeof schema === "boolean") {
    return anyForm;
  }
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
  const schema: SchemaNode = await tool.inputJsonSchema();
  return schemaFormOf(schema);
};

const formOfCall = async (callName: string, tool: AgentTool) =>
  `${callName}: ${firstSentenceOf(tool.description)}\ninput ${await inputFormOf(tool)}`;

export const actionFormOf = async ([toolName, tool]: [string, AgentTool]) => {
  const forms = await Promise.all(
    tool.joined === undefined
      ? [formOfCall(toolName, tool)]
      : Object.entries(tool.joined.operations).map(([op, operation]) =>
          formOfCall(operationText(toolName, op), operation)
        )
  );
  return forms.join("\n");
};
