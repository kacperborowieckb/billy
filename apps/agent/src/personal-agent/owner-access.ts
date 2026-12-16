import { personalAgentKeyPrefixes } from "./personal-agent-key-prefixes.ts";

const endedAtKey = `${personalAgentKeyPrefixes.access}ended-at`;

export const ownerAccess = (storage: Pick<DurableObjectStorage, "kv">) => {
  const hasEnded = () => storage.kv.get(endedAtKey) !== undefined;

  const end = (endedAt: string) => storage.kv.put(endedAtKey, endedAt);

  const restore = () => {
    storage.kv.delete(endedAtKey);
  };

  return { hasEnded, end, restore };
};
