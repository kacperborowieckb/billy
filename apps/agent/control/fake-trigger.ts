const fakeWatchPrefix = "watch: ";

const fakeControlPattern =
  /^watch-(?<op>pause|resume|stop|change|list): (?<word>[^|]+)(?:\|(?<newWord>.+))?$/u;

const triggerRunMarker = "Code found a new match for the watch of the Owner.";

const notesScriptFor = (word: string) =>
  `async function run(api) { const notes = await api.notes({ search: ${JSON.stringify(word)} }); return { values: notes.map((note) => ({ key: note.id, values: { note: note.text } })) }; }`;

export const isFakeWatchRequest = (request: string) =>
  request.startsWith(fakeWatchPrefix) || fakeControlPattern.test(request);

export const isFakeTriggerRun = (systemText: string) =>
  systemText.includes(triggerRunMarker);

const triggersCall = (input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-triggers-${String(input["op"])}`,
      type: "function",
      function: { name: "triggers", arguments: JSON.stringify(input) },
    },
  ],
});

const finalMessage = (toolResult: string) => ({
  role: "assistant",
  content: toolResult.includes("waits for the Owner's Approval")
    ? "Tap the button."
    : `Watch: ${toolResult}`,
});

const controlInputOf = (
  op: string,
  watchId: string,
  newWord: string | undefined
) =>
  op === "change" && newWord !== undefined
    ? {
        op,
        watchId,
        when: `a new note about ${newWord} arrives`,
        script: notesScriptFor(newWord),
      }
    : { op, watchId };

const fakeControlMessage = (
  { op = "list", newWord }: Readonly<Record<string, string | undefined>>,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return triggersCall({ op: "list" });
  }
  const watchId = /"watchId":"(?<id>[^"]+)"/u.exec(toolResult)?.groups?.["id"];
  return op === "list" || watchId === undefined
    ? finalMessage(toolResult)
    : triggersCall(controlInputOf(op, watchId, newWord));
};

export const fakeWatchMessage = (
  request: string,
  toolResult: string | undefined
) => {
  const control = fakeControlPattern.exec(request)?.groups;
  if (control !== undefined) {
    return fakeControlMessage(control, toolResult);
  }
  if (toolResult !== undefined) {
    return finalMessage(toolResult);
  }
  const word = request.slice(fakeWatchPrefix.length);
  return triggersCall({
    op: "set_up",
    label: `Notes about ${word}`.slice(0, 40),
    when: `a new note about ${word} arrives`,
    sources: { notes: true },
    script: notesScriptFor(word),
  });
};

export const fakeTriggerRunMessage = (instructionsAndContext: string) => ({
  role: "assistant",
  content: `Your watch found: ${/^Match: (?<match>.*)$/mu.exec(instructionsAndContext)?.groups?.["match"] ?? "nothing"}`,
});
