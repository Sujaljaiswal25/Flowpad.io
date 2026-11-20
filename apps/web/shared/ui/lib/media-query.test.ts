import { describe, expect, it } from "vitest";
import { COMPACT_MAX_WIDTH, COMPACT_QUERY, createMediaQueryStore } from "./media-query";
import type { MediaQueryListLike } from "./media-query";

/** A fake matchMedia whose result can be flipped, firing the change listeners. */
function fakeMatchMedia(initial: boolean) {
  const lists: { query: string; listeners: Set<() => void> }[] = [];
  let matches = initial;
  const matchMedia = (query: string): MediaQueryListLike => {
    const entry = { query, listeners: new Set<() => void>() };
    lists.push(entry);
    return {
      get matches() {
        return matches;
      },
      addEventListener: (_type, listener) => entry.listeners.add(listener),
      removeEventListener: (_type, listener) => entry.listeners.delete(listener),
    };
  };
  return {
    matchMedia,
    queries: () => lists.map((list) => list.query),
    listenerCount: () => lists.reduce((sum, list) => sum + list.listeners.size, 0),
    flip(next: boolean) {
      matches = next;
      lists.forEach((list) => list.listeners.forEach((listener) => listener()));
    },
  };
}

describe("compact breakpoint", () => {
  it("is everything under 768 px: 768 px and wider keeps the desktop layout", () => {
    expect(COMPACT_MAX_WIDTH).toBe(767);
    expect(COMPACT_QUERY).toBe("(max-width: 767px)");
  });
});

describe("createMediaQueryStore", () => {
  it("reads the current match as its snapshot", () => {
    const fake = fakeMatchMedia(true);
    const store = createMediaQueryStore(COMPACT_QUERY, fake.matchMedia);
    expect(store.getSnapshot()).toBe(true);
    fake.flip(false);
    expect(store.getSnapshot()).toBe(false);
  });

  it("asks matchMedia for the given query", () => {
    const fake = fakeMatchMedia(false);
    createMediaQueryStore("(min-width: 1px)", fake.matchMedia).getSnapshot();
    expect(fake.queries()).toEqual(["(min-width: 1px)"]);
  });

  it("tells subscribers about a change and stops after unsubscribe", () => {
    const fake = fakeMatchMedia(false);
    const store = createMediaQueryStore(COMPACT_QUERY, fake.matchMedia);
    let calls = 0;
    const unsubscribe = store.subscribe(() => calls++);
    fake.flip(true);
    expect(calls).toBe(1);
    unsubscribe();
    expect(fake.listenerCount()).toBe(0);
    fake.flip(false);
    expect(calls).toBe(1);
  });

  it("is false on the server and without matchMedia (never throws)", () => {
    const store = createMediaQueryStore(COMPACT_QUERY, undefined);
    expect(store.getServerSnapshot()).toBe(false);
    expect(store.getSnapshot()).toBe(false);
    expect(() => store.subscribe(() => {})()).not.toThrow();
  });
});
