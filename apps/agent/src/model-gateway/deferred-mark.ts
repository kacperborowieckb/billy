interface PerhapsDeferred {
  readonly deferred?: true;
}

export const deferredMarkOf = ({
  deferred,
}: PerhapsDeferred): PerhapsDeferred =>
  deferred === undefined ? {} : { deferred };
