import { describe, it, expect } from "vitest";
import {
  lngLatToTile,
  enumerateTilesForBBox,
  computeBBoxFromPoints,
} from "../offlineTileDownloader";

describe("offlineTileDownloader", () => {
  it("computes valid XYZ tile coordinates and respects maxTiles cap", () => {
    const t = lngLatToTile(28.28, -15.41, 10);
    expect(t.x).toBeGreaterThan(0);
    expect(t.y).toBeGreaterThan(0);

    const bbox = computeBBoxFromPoints([
      { latitude: -15.41, longitude: 28.28 },
      { latitude: -15.35, longitude: 28.35 },
    ]);
    expect(bbox).not.toBeNull();
    const tiles = enumerateTilesForBBox(bbox!, 9, 13, 50);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(50);
  });
});
