import { approvalStack, messageOf, stackOf } from "../../scripts/markup";
import type { Step } from "../../scripts/markup";

type Speaker = "you" | "him" | "card";

const speakerOf = ({ you, approval }: Step): Speaker => {
  if (approval) {
    return "card";
  }
  return you ? "you" : "him";
};

const bodyOf = ({ you, him, approval }: Step) => {
  if (approval) {
    return approvalStack(approval, "button");
  }
  return stackOf(you ? { text: you } : messageOf(him ?? ""));
};

export const rowsOf = (talk: readonly Step[]) =>
  talk.map((step, index) => {
    const speaker = speakerOf(step);
    const isRich = typeof step.him === "object";
    const isFollow = index > 0 && speakerOf(talk[index - 1] ?? {}) === speaker;
    return {
      className: [
        "chat-row",
        speaker === "you" ? "chat-row--you" : "chat-row--him",
        speaker === "card" && "chat-row--card",
        isFollow && "is-follow",
        isRich && "is-wide",
      ]
        .filter(Boolean)
        .join(" "),
      html: bodyOf(step),
    };
  });
