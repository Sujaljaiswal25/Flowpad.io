// The editor's one layout breakpoint (UI task U6.6): under 768 px the chrome is the phone
// layout (toolbar at the bottom, style sheet, shrunk header). The CSS modules repeat the
// number in their @media rules (CSS cannot import it); compact-breakpoint.test.ts fails when
// one of them differs from COMPACT_MAX_WIDTH.

export const COMPACT_MAX_WIDTH = 767;
export const COMPACT_QUERY = `(max-width: ${COMPACT_MAX_WIDTH}px)`;

/** The part of MediaQueryList the store uses (a fake in tests). */
export interface MediaQueryListLike {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

export type MatchMedia = (query: string) => MediaQueryListLike;

/** The three functions useSyncExternalStore needs. Without matchMedia (server) it is false. */
export function createMediaQueryStore(query: string, matchMedia: MatchMedia | undefined) {
  return {
    subscribe(listener: () => void): () => void {
      if (!matchMedia) return () => {};
      const list = matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    getSnapshot(): boolean {
      return matchMedia ? matchMedia(query).matches : false;
    },
    getServerSnapshot(): boolean {
      return false;
    },
  };
}
