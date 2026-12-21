export const mailChoiceNames = {
  send: "Send",
  save: "Save as draft",
  no: "No",
} as const;

export const sentMailReplies = {
  executed: "Sent.",
  failed: "The mail was not sent",
  unconfirmed:
    "I cannot confirm that the mail left. I do not try it again. Look in your sent mail first.",
};

export const savedDraftReplies = {
  executed: "Saved as a draft. Nothing was sent.",
  failed: "The draft was not saved, and nothing was sent",
  unconfirmed:
    "I cannot confirm that the draft was saved. Nothing was sent. Look in your drafts first.",
};
