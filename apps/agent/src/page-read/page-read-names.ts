export const readPageToolName = "read_page";

const pageDestinationOpening = "page:";

export const pageDestinationOf = (host: string) =>
  `${pageDestinationOpening}${host}`;

export const pageConnectionKind = "page";

export const withoutPageHost = (destination: string) =>
  destination.startsWith(pageDestinationOpening)
    ? pageConnectionKind
    : destination;
