import { Option, Schema } from "effect";

const setPrefix = "contact: ";

const readRequest = "my contact details?";

const deletePrefix = "contact delete: ";

const forgetPrefix = "forget contact: ";

const ReadSchema = Schema.fromJsonString(
  Schema.Struct({
    details: Schema.Array(
      Schema.Struct({ name: Schema.String, value: Schema.String })
    ),
    missing: Schema.Array(Schema.String),
  })
);

const ChangedSchema = Schema.fromJsonString(
  Schema.Struct({ detailId: Schema.String, name: Schema.String })
);

const decodeRead = Schema.decodeUnknownOption(ReadSchema);

const decodeChanged = Schema.decodeUnknownOption(ChangedSchema);

export const isFakeContactDetailMessage = (ownerText: string) =>
  ownerText === readRequest ||
  [setPrefix, deletePrefix, forgetPrefix].some((prefix) =>
    ownerText.startsWith(prefix)
  );

const toolCall = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const callOf = (ownerText: string) => {
  if (ownerText === readRequest) {
    return toolCall("contact_details", { action: "read" });
  }
  if (ownerText.startsWith(deletePrefix)) {
    return toolCall("contact_details", {
      action: "delete",
      name: ownerText.slice(deletePrefix.length),
    });
  }
  if (ownerText.startsWith(forgetPrefix)) {
    return toolCall("forget_preview", {
      noteIds: [],
      profileEntryIds: [],
      contactDetailNames: [ownerText.slice(forgetPrefix.length)],
    });
  }
  const [name = "", value = ""] = ownerText.slice(setPrefix.length).split("|");
  return toolCall("contact_details", { action: "set", name, value });
};

const answerOf = (ownerText: string, toolResult: string) => {
  if (toolResult.includes("preview_waits_for_tap")) {
    return "Preview ready, tap Approve to delete.";
  }
  const read = decodeRead(toolResult);
  if (Option.isSome(read)) {
    const { details, missing } = read.value;
    const kept = details.map(({ name, value }) => `${name} ${value}`);
    return `Contact Details: ${kept.join("; ") || "none"}. Missing: ${missing.join(", ") || "none"}`;
  }
  const done = ownerText.startsWith(deletePrefix) ? "Deleted" : "Saved";
  return Option.match(decodeChanged(toolResult), {
    onNone: () => `Not done: ${toolResult}`,
    onSome: ({ name }) => `${done} contact detail: ${name}`,
  });
};

export const fakeContactDetailMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? callOf(ownerText)
    : { role: "assistant", content: answerOf(ownerText, toolResult) };
