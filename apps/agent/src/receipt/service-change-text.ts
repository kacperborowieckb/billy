export const spokenName = (name: string) => name.replaceAll(/[._-]/gu, " ");

export const serviceChangeText = (connection: string, tool: string) =>
  `A change was made in ${spokenName(connection)} with ${spokenName(tool)}`;
