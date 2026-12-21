import type { FakeMail } from "./fake-gmail-inbox.ts";

export const fakeGmailTravelLabel = { id: "Label_7", name: "Travel" } as const;

const userLabelNames: Readonly<Record<string, string>> = {
  [fakeGmailTravelLabel.id]: fakeGmailTravelLabel.name,
};

const systemLabels = [
  "INBOX",
  "UNREAD",
  "STARRED",
  "IMPORTANT",
  "SENT",
  "TRASH",
  "SPAM",
  "CATEGORY_PERSONAL",
  "CATEGORY_SOCIAL",
  "CATEGORY_PROMOTIONS",
  "CATEGORY_UPDATES",
  "CATEGORY_FORUMS",
];

export const fakeGmailLabelList = {
  labels: [
    ...systemLabels.map((labelId) => ({
      labelId,
      name: labelId,
      labelType: "SYSTEM",
    })),
    ...Object.entries(userLabelNames).map(([labelId, name]) => ({
      labelId,
      name,
      labelType: "USER",
    })),
  ],
};

type ToolArguments = Readonly<Record<string, unknown>>;

interface LabelChange {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

export type FakeGmailLabelAnswer =
  | { readonly _tag: "Changed"; readonly result: object }
  | { readonly _tag: "Refused"; readonly message: string };

const labelsIn = (value: unknown) =>
  Array.isArray(value) ? value.map(String) : [];

const changeOf = (
  tool: string,
  args: ToolArguments
): LabelChange | undefined => {
  switch (tool) {
    case "label_thread":
    case "label_message": {
      return { add: labelsIn(args["labelIds"]), remove: [] };
    }
    case "unlabel_thread":
    case "unlabel_message": {
      return { add: [], remove: labelsIn(args["labelIds"]) };
    }
    case "update_message_labels": {
      return {
        add: labelsIn(args["addLabelIds"]),
        remove: labelsIn(args["removeLabelIds"]),
      };
    }
    case "trash_thread":
    case "trash_message": {
      return { add: ["TRASH"], remove: ["INBOX"] };
    }
    default: {
      return undefined;
    }
  }
};

const isCategory = (labelId: string) => labelId.startsWith("CATEGORY_");

const labelsAfter = (
  labelIds: readonly string[],
  { add, remove }: LabelChange
) => {
  const replacesCategory = add.some(isCategory);
  const kept = labelIds.filter(
    (labelId) =>
      !remove.includes(labelId) && !(replacesCategory && isCategory(labelId))
  );
  return [...new Set([...kept, ...add])];
};

const isChangedBy = (args: ToolArguments) => (mail: FakeMail) =>
  args["threadId"] === undefined
    ? mail.id === args["messageId"]
    : mail.threadId === args["threadId"];

const isKnown = (labelId: string) =>
  fakeGmailLabelList.labels.some((label) => label.labelId === labelId);

export const createFakeGmailLabels = (initialMails: readonly FakeMail[]) => {
  let mails = initialMails;
  return {
    mails: () => mails,
    labels: (): Readonly<Record<string, readonly string[]>> =>
      Object.fromEntries(
        mails.map(({ id, labelIds }) => [id, labelIds.toSorted()])
      ),
    write: (
      tool: string,
      args: ToolArguments
    ): FakeGmailLabelAnswer | undefined => {
      const change = changeOf(tool, args);
      if (change === undefined) {
        return;
      }
      const unknown = [...change.add, ...change.remove].find(
        (labelId) => !isKnown(labelId)
      );
      if (unknown !== undefined) {
        return { _tag: "Refused", message: `Invalid label: ${unknown}` };
      }
      const isChanged = isChangedBy(args);
      if (!mails.some(isChanged)) {
        return { _tag: "Refused", message: "Requested entity was not found." };
      }
      mails = mails.map((mail) =>
        isChanged(mail)
          ? { ...mail, labelIds: labelsAfter(mail.labelIds, change) }
          : mail
      );
      const labelIds = mails.find(isChanged)?.labelIds ?? [];
      return {
        _tag: "Changed",
        result:
          tool === "update_message_labels"
            ? {
                messageId: args["messageId"],
                ...(labelIds.length === 0 ? {} : { labelIds }),
              }
            : {},
      };
    },
  };
};
