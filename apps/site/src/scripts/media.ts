export const calmQuery = "(prefers-reduced-motion: reduce)";
export const movingQuery = "(prefers-reduced-motion: no-preference)";
export const stagedQuery = `(min-height: 620px) and ${movingQuery}`;
export const finePointerQuery = `(hover: hover) and (pointer: fine) and ${movingQuery}`;

type Cleanup = () => void;

export const whileMatches = (query: string, start: () => Cleanup): Cleanup => {
  const media = window.matchMedia(query);
  let cleanup: Cleanup | undefined;
  const sync = () => {
    cleanup?.();
    cleanup = media.matches ? start() : undefined;
  };
  media.addEventListener("change", sync);
  sync();
  return () => {
    media.removeEventListener("change", sync);
    cleanup?.();
    cleanup = undefined;
  };
};

export const listen = <Name extends keyof HTMLElementEventMap>(
  target: HTMLElement | Window,
  name: Name,
  handle: (event: HTMLElementEventMap[Name]) => void
): Cleanup => {
  const listener = handle as EventListener;
  target.addEventListener(name, listener, { passive: true });
  return () => target.removeEventListener(name, listener);
};

export const all =
  (...cleanups: readonly Cleanup[]): Cleanup =>
  () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
