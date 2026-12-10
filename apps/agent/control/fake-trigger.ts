const fakeWatchPrefix = "watch: ";

const triggerRunMarker = "Code found a new match for the watch of the Owner.";

const notesScriptFor = (word: string) =>
  `async function run(api) { const notes = await api.notes({ search: ${JSON.stringify(word)} }); return { values: notes.map((note) => ({ key: note.id, values: { note: note.text } })) }; }`;

export const isFakeWatchRequest = (request: string) =>
  request.startsWith(fakeWatchPrefix);

export const isFakeTriggerRun = (systemText: string) =>
  systemText.includes(triggerRunMarker);

export const fakeWatchMessage = (
  request: string,
  toolResult: string | undefined
) => {
  if (toolResult !== undefined) {
    return {
      role: "assistant",
      content: toolResult.includes("waits for the Owner's Approval")
        ? "Tap Start to watch."
        : `Watch: ${toolResult}`,
    };
  }
  const word = request.slice(fakeWatchPrefix.length);
  return {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: "call-triggers",
        type: "function",
        function: {
          name: "triggers",
          arguments: JSON.stringify({
            op: "set_up",
            label: `Notes about ${word}`.slice(0, 40),
            when: `a new note about ${word} arrives`,
            sources: { notes: true },
            script: notesScriptFor(word),
          }),
        },
      },
    ],
  };
};

export const fakeTriggerRunMessage = (instructionsAndContext: string) => ({
  role: "assistant",
  content: `Your watch found: ${/^Match: (?<match>.*)$/mu.exec(instructionsAndContext)?.groups?.["match"] ?? "nothing"}`,
});
