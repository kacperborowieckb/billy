import type { PageSource, PageSources, SourceData } from "./page-drawing.ts";

const isWebLink = (text: string) => /^https?:\/\/[^\s/]\S*$/iu.test(text);

const textsIn = (data: SourceData): readonly string[] => {
  if (typeof data === "string") {
    return [data];
  }
  return data === null || typeof data !== "object"
    ? []
    : Object.values(data).flatMap(textsIn);
};

export const linksIn = (data: SourceData) => textsIn(data).filter(isWebLink);

export const linksOfSource = ({ data }: PageSource) => linksIn(data);

export const linksBySource = (sources: PageSources) =>
  Object.fromEntries(
    Object.entries(sources).map(([name, source]) => [
      name,
      linksOfSource(source),
    ])
  );
