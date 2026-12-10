// Small color math: mixing, and the WCAG contrast ratio.

import { type ColorInput, parseColor, RGBA } from "@opentui/core";

function channels(color: ColorInput): [number, number, number] {
  const [r, g, b] = parseColor(color).toInts();
  return [r, g, b];
}

/** The color `amount` of the way from `from` to `to`: mix({ from: "#000000", to: "#ffffff", amount: 0.5 }) -> #808080. */
export function mix({ from, to, amount }: { from: ColorInput; to: ColorInput; amount: number }): RGBA {
  const a = channels(from);
  const b = channels(to);
  const [r, g, bl] = a.map((v, i) => Math.round(v + (b[i]! - v) * amount)) as [number, number, number];
  return RGBA.fromInts(r, g, bl);
}

/** Relative luminance, as WCAG 2 defines it: 0 for black, 1 for white. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG 2 contrast ratio of two colors, from 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
