// A shimmer: a bright band that slides once across a text, left to right.
// From the honk prototype on the branch of honk-proto-shimmer.
//
//   frame 1:  [> ] ...
//   frame 2:  >[  ]...
//
// useShimmer(key, length) runs one sweep each time `key` changes to a new
// non-null value, then stops: no timer runs while nothing moves. With `loop`,
// the sweeps go on until `key` is null.

import type { ColorInput } from "@opentui/core";
import { useAnimationTick } from "@opentui/react";
import { useEffect, useState } from "react";
import { mix } from "./color.ts";

/** How many cells on each side of the center still get some of the light. */
const BAND = 3;

/** The band moves one cell per frame, at this rate. */
const FRAMES_PER_SECOND = 28;

/** The center of the band, in cells, while a sweep runs; null when still. */
export function useShimmer(key: string | null, length: number, { loop = false } = {}): number | null {
  const [center, setCenter] = useState<number | null>(null);
  // A new key starts a new sweep.
  useEffect(() => setCenter(key === null ? null : -BAND), [key]);
  // The renderer's own animation clock moves the band, and stops when it is still.
  useAnimationTick(center === null ? undefined : FRAMES_PER_SECOND, () => {
    setCenter((at) => {
      if (at === null) return null;
      if (at < length + BAND) return at + 1;
      return loop ? -BAND : null;
    });
  });
  return center;
}

/**
 * The color of cell `index`: `base`, brighter toward `light` the nearer it is
 * to the center. Only a theme with motion runs a sweep, so both are real colors.
 */
export function shimmerColor({
  index,
  center,
  base,
  light,
}: {
  index: number;
  center: number | null;
  base: ColorInput;
  light: ColorInput;
}): ColorInput {
  if (center === null) return base;
  const distance = Math.abs(index - center);
  if (distance > BAND) return base;
  // 1 at the center, falling off smoothly to 0 past the band.
  const amount = Math.cos(((distance / (BAND + 1)) * Math.PI) / 2);
  return mix({ from: base, to: light, amount });
}
