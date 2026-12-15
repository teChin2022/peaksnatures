import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StarRating } from "@/components/reviews/star-rating";

const stars = (rating: number) => {
  const html = renderToStaticMarkup(createElement(StarRating, { rating }));
  const svgs = html.match(/<svg[\s\S]*?<\/svg>/g)!;
  return svgs.map((svg) => {
    const fill = svg.match(/style="[^"]*fill:([^;"]+)/)![1].trim();
    if (fill.startsWith("url(")) return "half";
    return fill === "#8A6A2F" ? "full" : "empty";
  });
};

// Re-critique 2026-12-16 (F14): Math.round showed five full stars beside 4.5-4.9, more than the guests gave.
describe("StarRating", () => {
  it("never rounds up: whole stars, then a half star from .5", () => {
    expect(stars(4.1)).toEqual(["full", "full", "full", "full", "empty"]);
    expect(stars(4.5)).toEqual(["full", "full", "full", "full", "half"]);
    expect(stars(4.9)).toEqual(["full", "full", "full", "full", "half"]);
    expect(stars(5)).toEqual(["full", "full", "full", "full", "full"]);
    expect(stars(3.5)).toEqual(["full", "full", "full", "half", "empty"]);
  });

  it("keeps each star one svg, so the stars' pop-in stagger (nth-child) still counts five", () => {
    const html = renderToStaticMarkup(createElement(StarRating, { rating: 4.5 }));
    expect(html.match(/<svg/g)).toHaveLength(5);
    const half = html.match(/<svg[\s\S]*?<\/svg>/g)![4];
    const id = half.match(/fill:url\(#([^)]+)\)/)![1];
    expect(half).toContain(`<linearGradient id="${id}"`);
  });
});
