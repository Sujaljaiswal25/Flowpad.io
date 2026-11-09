import { describe, expect, it } from "vitest";
import { svgSize } from "./svg-size";

describe("svgSize", () => {
  it("reads width and height in px or without a unit", () => {
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="640">')).toEqual({
      width: 1200,
      height: 640,
    });
    expect(svgSize("<svg width='800px' height='450.5px' viewBox='0 0 10 10'>")).toEqual({
      width: 800,
      height: 451,
    });
  });

  it("falls back to the viewBox when width or height is missing or not in px", () => {
    expect(svgSize('<svg viewBox="0 0 1600 900">')).toEqual({ width: 1600, height: 900 });
    expect(svgSize('<svg width="100%" height="100%" viewBox="-10 -20 640,480">')).toEqual({
      width: 640,
      height: 480,
    });
  });

  it("reads only the root <svg> tag, not nested elements", () => {
    const text =
      '<?xml version="1.0"?>\n<svg viewBox="0 0 300 200"><rect width="9" height="9"/></svg>';
    expect(svgSize(text)).toEqual({ width: 300, height: 200 });
  });

  it("returns null when no positive size can be found", () => {
    expect(svgSize("")).toBeNull();
    expect(svgSize("<html></html>")).toBeNull();
    expect(svgSize('<svg width="0" height="10">')).toBeNull();
    expect(svgSize('<svg viewBox="0 0 -5 10">')).toBeNull();
    expect(svgSize('<svg width="abc" height="def">')).toBeNull();
  });
});
