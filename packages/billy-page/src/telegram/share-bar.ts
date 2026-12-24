import type { ShareAnswer, SharedForm } from "./page-requests.ts";

const formNames: Readonly<Record<SharedForm, string>> = {
  pdf: "PDF",
  picture: "Picture",
  csv: "Table",
};

const formsInOrder = ["pdf", "picture", "csv"] as const;

const waitingText = "I am making the copy…";

const failedText = "The copy did not work. Try again.";

const notAskedText = "I could not write to you in the chat. Try again.";

const textOfAnswer = (answer: ShareAnswer) =>
  answer._tag === "NotCopied" ? answer.reason : "The copy is in your chat.";

const buttonOf = (label: string) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  return button;
};

interface PageActions {
  readonly share: (form: SharedForm) => Promise<ShareAnswer>;
  readonly ask: () => Promise<void>;
}

export const showPageActions = ({ share, ask }: PageActions) => {
  const bar = document.createElement("footer");
  bar.className = "share";
  const open = buttonOf("Share");
  open.ariaExpanded = "false";
  const askBilly = buttonOf("Ask Billy about this page");
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(askBilly, open);
  const forms = document.createElement("div");
  forms.className = "forms";
  forms.hidden = true;
  const status = document.createElement("p");
  status.role = "status";

  const showForms = (shown: boolean) => {
    forms.hidden = !shown;
    actions.hidden = shown;
    open.ariaExpanded = String(shown);
  };

  const shareAs = async (form: SharedForm) => {
    showForms(false);
    open.disabled = true;
    status.textContent = waitingText;
    try {
      status.textContent = textOfAnswer(await share(form));
    } catch {
      status.textContent = failedText;
    }
    open.disabled = false;
    open.focus();
  };

  const askInChat = async () => {
    askBilly.disabled = true;
    status.textContent = "";
    try {
      await ask();
    } catch {
      status.textContent = notAskedText;
    }
    askBilly.disabled = false;
  };

  const buttons = formsInOrder.map((form) => {
    const button = buttonOf(formNames[form]);
    button.addEventListener("click", () => {
      void shareAs(form);
    });
    return button;
  });
  forms.append(...buttons);
  open.addEventListener("click", () => {
    status.textContent = "";
    showForms(true);
    buttons[0]?.focus();
  });
  askBilly.addEventListener("click", () => {
    void askInChat();
  });
  bar.append(status, actions, forms);
  document.body.append(bar);
};
