const errorOf = (body: unknown) =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  typeof body.error === "string"
    ? body.error
    : "The Lab got no readable answer.";

const answerOf = async <Answer>(
  path: string,
  request: RequestInit
): Promise<Answer> => {
  const response = await fetch(path, {
    ...request,
    headers: { "x-billy-lab": "1" },
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    throw new Error(errorOf(body));
  }
  return body as Answer;
};

export const readFromLab = <Answer>(
  path: string,
  query: Readonly<Record<string, string>> = {}
) => answerOf<Answer>(`${path}?${new URLSearchParams(query)}`, {});

export const sendToLab = <Answer>(path: string, body: unknown) =>
  answerOf<Answer>(path, { method: "POST", body: JSON.stringify(body) });
