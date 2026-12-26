import tokens from "@repo/tokens/tokens.json";

const colorOf = (name: string) => {
  const token = tokens.color.tokens.find((entry) => entry.name === name);
  if (!token) {
    throw new Error(`@repo/tokens has no color "${name}"`);
  }
  const { value } = token;
  return typeof value === "string" ? value : value.light;
};

export const brand = {
  pen: colorOf("pen"),
  accent: colorOf("pen-accent"),
  type: colorOf("paper-ink"),
};

export const materials = {
  paper: colorOf("paper-page"),
  dot: colorOf("paper-dot"),
  desk: "#cdc8bd",
  cover: "#23262e",
  pageEdge: "#e6e2d9",
  wire: "#8b8f99",
  roof: "#f5bf2b",
  sun: "#f5bf2b",
  water: "#8fb1dc",
  cloud: "#c9d3e2",
  phone: "#dd6b52",
} as const;
