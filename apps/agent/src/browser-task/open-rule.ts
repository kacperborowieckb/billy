const addressOf = (url: string) => URL.parse(url)?.href ?? url;

export interface OpenRule {
  readonly permits: (url: string) => boolean;
  readonly sawPage: (url: string) => void;
}

export const openRuleOf = (knownUrls: readonly string[]): OpenRule => {
  const known = new Set(knownUrls.map(addressOf));
  let sawPageText = false;
  return {
    permits: (url) => !sawPageText || known.has(addressOf(url)),
    sawPage: (url) => {
      sawPageText = true;
      known.add(addressOf(url));
    },
  };
};
