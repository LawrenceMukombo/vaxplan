import { describe, it, expect } from "vitest";
import { optimizeOutreachLocations } from "../services/gisIntelligenceService";

describe("optimizeOutreachLocations", () => {
  it("clusters unserved villages and ranks highest zero-dose outreach sites first", () => {
    const villages = [
      { id: 1, name: "North A", latitude: -14.0, longitude: 28.0, population: 800, zeroDoseEstimate: 20, distanceToNearestFacilityKm: 9 },
      { id: 2, name: "North B", latitude: -14.01, longitude: 28.01, population: 600, zeroDoseEstimate: 15, distanceToNearestFacilityKm: 10 },
      { id: 3, name: "South A", latitude: -14.5, longitude: 28.5, population: 200, zeroDoseEstimate: 4, distanceToNearestFacilityKm: 8 },
    ];
    const sites = optimizeOutreachLocations(villages, 2);
    expect(sites).toHaveLength(2);
    expect(sites[0].rank).toBe(1);
    expect(sites[0].estimatedZeroDose).toBe(35);
    expect(sites[0].coveredVillageCount).toBe(2);
    expect(sites[1].rank).toBe(2);
    expect(sites[1].estimatedZeroDose).toBe(4);
  });

  it("returns empty array when no unserved villages exist", () => {
    expect(optimizeOutreachLocations([], 5)).toEqual([]);
  });
});
