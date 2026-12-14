const isJson = (text: string) => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

const closingFence = /\s*```\s*$/u;

export const closingObjectOf = (answer: string) => {
  const text = answer.replace(closingFence, "").trim();
  if (!text.endsWith("}")) {
    return text;
  }
  for (
    let start = text.indexOf("{");
    start !== -1;
    start = text.indexOf("{", start + 1)
  ) {
    const candidate = text.slice(start);
    if (isJson(candidate)) {
      return candidate;
    }
  }
  return text;
};
