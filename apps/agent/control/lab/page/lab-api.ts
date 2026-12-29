const errorOf = (body: unknown) =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  typeof body.error === "string"
    ? body.error
    : "The Lab got no readable answer.";

export const readFromLab = async <Answer>(
  path: string,
  query: Readonly<Record<string, string>> = {}
): Promise<Answer> => {
  const response = await fetch(`${path}?${new URLSearchParams(query)}`, {
    headers: { "x-billy-lab": "1" },
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    throw new Error(errorOf(body));
  }
  return body as Answer;
};
