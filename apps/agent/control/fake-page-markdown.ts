import type { SitePart } from "../browser-trial/test-site/site-page.ts";
import {
  testSitePageOf,
  testSitePath,
} from "../browser-trial/test-site/test-site.ts";

const markdownOf = (part: SitePart, pageUrl: string): string[] => {
  switch (part.kind) {
    case "text":
    case "button": {
      return [part.text];
    }
    case "link": {
      return [`[${part.text}](${new URL(part.href, pageUrl).href})`];
    }
    case "form":
    case "frame":
    case "calendar": {
      return [];
    }
    default: {
      return part satisfies never;
    }
  }
};

const testSiteAddress = `https://site.test${testSitePath}/`;

export const fakePageMarkdownAnswerOf = (url: string) => {
  if (!url.startsWith(testSiteAddress)) {
    return;
  }
  const { status, title, parts } = testSitePageOf({
    url,
    visitedBefore: false,
  });
  return {
    success: true,
    result: parts.flatMap((part) => markdownOf(part, url)).join("\n\n"),
    meta: { status, title, finalUrl: url },
  };
};
