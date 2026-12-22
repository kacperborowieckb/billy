import { Data, Option, Schema } from "effect";

export const excludedSitesVar = "BROWSER_EXCLUDED_SITES";

const SiteDomain = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/u))
);

export const ExcludedSitesSchema = Schema.Array(SiteDomain);

export type ExcludedSites = typeof ExcludedSitesSchema.Type;

export class ExcludedSitesInvalid extends Data.TaggedError(
  "ExcludedSitesInvalid"
) {
  override readonly message = `${excludedSitesVar}: missing or not a list of domains such as example.com`;
}

const decodeSites = Schema.decodeUnknownOption(ExcludedSitesSchema);

export const excludedSitesOf = (setting: unknown) =>
  Option.getOrThrowWith(decodeSites(setting), () => new ExcludedSitesInvalid());

export const isOnExcludedSite = (url: string, sites: ExcludedSites) => {
  const host = URL.parse(url)?.hostname.replace(/\.$/u, "") ?? "";
  return sites.some((site) => host === site || host.endsWith(`.${site}`));
};
