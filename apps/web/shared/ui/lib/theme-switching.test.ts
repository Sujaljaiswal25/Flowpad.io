import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createThemeSwitching,
  THEME_SWITCHING_ATTRIBUTE,
  THEME_SWITCH_MS,
} from "./theme-switching";

function fakeRoot() {
  const attributes = new Map<string, string>();
  return {
    attributes,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
  };
}

describe("createThemeSwitching", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sets the attribute for THEME_SWITCH_MS, then removes it", () => {
    const root = fakeRoot();
    const switching = createThemeSwitching(root, () => false);
    switching.start();
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(true);
    vi.advanceTimersByTime(THEME_SWITCH_MS - 1);
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(true);
    vi.advanceTimersByTime(1);
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(false);
  });

  it("restarts the timer on a second change (one timer at a time)", () => {
    const root = fakeRoot();
    const switching = createThemeSwitching(root, () => false);
    switching.start();
    vi.advanceTimersByTime(100);
    switching.start();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(100);
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(true);
    vi.advanceTimersByTime(THEME_SWITCH_MS);
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(false);
  });

  it("never sets the attribute or a timer with reduced motion", () => {
    const root = fakeRoot();
    const switching = createThemeSwitching(root, () => true);
    switching.start();
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dispose clears the timer and the attribute", () => {
    const root = fakeRoot();
    const switching = createThemeSwitching(root, () => false);
    switching.start();
    switching.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(root.attributes.has(THEME_SWITCHING_ATTRIBUTE)).toBe(false);
  });
});
