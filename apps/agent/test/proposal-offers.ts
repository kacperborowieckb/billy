import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";

export const choice = (name: string, ...actions: unknown[]) => ({
  name,
  actions,
});

export const offerOf = (...choices: readonly ReturnType<typeof choice>[]) => ({
  callTool: makeProposalToolName,
  input: { choices },
});

export const offerToRemember = (name: string) =>
  offerOf(
    choice(name, {
      tool: updateProfileToolName,
      input: { action: "add", kind: "fact", source: "owner", text: name },
    })
  );
