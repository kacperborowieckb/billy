export const readPageToolName = "read_page";

const pageDestinationOpening = "page:";

export const pageDestinationOf = (host: string) =>
  `${pageDestinationOpening}${host}`;
