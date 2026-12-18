export const readPageToolName = "read_page";

const pageDestinationOpening = "page:";

export const pageDestinationOf = (host: string) =>
  `${pageDestinationOpening}${host}`;

export const withoutPageHost = (destination: string) =>
  destination.startsWith(pageDestinationOpening) ? "page" : destination;
