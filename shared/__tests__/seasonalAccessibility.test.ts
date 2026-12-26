import { describe, it, expect } from "vitest";
import {
  evaluateSeasonalAccessibility,
  evaluateWhoLqasLot,
} from "../seasonalAccessibility";

describe("evaluateSeasonalAccessibility", () => {
  it("classifies <5 km flat walking as fixed site without rainy cut-off", () => {
    const res = evaluateSeasonalAccessibility({
      distanceKm: 3.0,
      transportMode: "walking",
      terrainBarrier: "flat",
    });
    expect(res.recommendedStrategy).toBe("fixed");
    expect(res.rainyCutOffRisk).toBe(false);
    expect(res.rainySeasonMinutes).toBeGreaterThan(res.drySeasonMinutes);
  });

  it("classifies 8 km flat walking as outreach or flags floodplain cut-off as mobile_htr", () => {
    const flat = evaluateSeasonalAccessibility({
      distanceKm: 6.0,
      transportMode: "bicycle",
      terrainBarrier: "flat",
    });
    expect(flat.recommendedStrategy).toBe("outreach");
    expect(flat.rainyCutOffRisk).toBe(false);

    const flood = evaluateSeasonalAccessibility({
      distanceKm: 8.0,
      transportMode: "walking",
      terrainBarrier: "floodplain",
    });
    expect(flood.rainyCutOffRisk).toBe(true);
    expect(flood.recommendedStrategy).toBe("mobile_htr");
  });
});

describe("evaluateWhoLqasLot", () => {
  it("passes lots with <= 3 unvaccinated and flags mop-up above threshold", () => {
    const pass = evaluateWhoLqasLot({ childrenSampled: 60, childrenVaccinated: 58, decisionThresholdMaxUnvaccinated: 3 });
    expect(pass.passStatus).toBe("pass");
    expect(pass.mopUpRequired).toBe(false);
    expect(pass.childrenUnvaccinated).toBe(2);

    const intermediate = evaluateWhoLqasLot({ childrenSampled: 60, childrenVaccinated: 54, decisionThresholdMaxUnvaccinated: 3 });
    expect(intermediate.passStatus).toBe("intermediate");
    expect(intermediate.mopUpRequired).toBe(true);

    const fail = evaluateWhoLqasLot({ childrenSampled: 60, childrenVaccinated: 48, decisionThresholdMaxUnvaccinated: 3 });
    expect(fail.passStatus).toBe("fail");
    expect(fail.mopUpRequired).toBe(true);
  });
});
