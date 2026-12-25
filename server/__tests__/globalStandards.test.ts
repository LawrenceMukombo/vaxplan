import { describe, it, expect } from "vitest";
import {
  evaluateWhoColdChainExcursion,
  computeWhoVerificationFactor,
} from "../routes/globalStandards";
import {
  buildFhirAdverseEvent,
  buildFhirMeasureReport,
} from "../services/hisInteropService";

describe("WHO Cold Chain Excursion Evaluation (EVM E2)", () => {
  it("flags heat alarms above 8.0°C and freeze alarms below 2.0°C", () => {
    expect(evaluateWhoColdChainExcursion(5.2)).toEqual({
      isExcursion: false,
      excursionType: null,
    });
    expect(evaluateWhoColdChainExcursion(8.5)).toEqual({
      isExcursion: true,
      excursionType: "heat_alarm",
    });
    expect(evaluateWhoColdChainExcursion(1.2)).toEqual({
      isExcursion: true,
      excursionType: "freeze_alarm",
    });
  });
});

describe("WHO DQA Verification Factor", () => {
  it("calculates verification factor and accuracy ratio accurately", () => {
    expect(computeWhoVerificationFactor(95, 100)).toEqual({
      verificationFactor: 0.95,
      accuracyRatioPercent: 95,
    });
    expect(computeWhoVerificationFactor(120, 100)).toEqual({
      verificationFactor: 1.2,
      accuracyRatioPercent: 120,
    });
    expect(computeWhoVerificationFactor(0, 0)).toEqual({
      verificationFactor: 1,
      accuracyRatioPercent: 100,
    });
  });
});

describe("HL7 FHIR R4 AdverseEvent & MeasureReport Builders", () => {
  it("builds a valid FHIR R4 AdverseEvent resource", () => {
    const evt = buildFhirAdverseEvent({
      id: "aefi-1",
      clientId: "client-1",
      vaccinationId: "vax-1",
      vaccineName: "Penta3",
      batchNumber: "LOT-2026A",
      onsetDate: "2026-09-10T10:00:00Z",
      reportedDate: "2026-09-10T12:00:00Z",
      isSerious: true,
      reactionCode: "NE80.3",
      reactionDescription: "High fever >39C",
      outcome: "recovering",
      causalityClassification: "consistent_causal",
    });
    expect(evt.resourceType).toBe("AdverseEvent");
    expect(evt.seriousness.coding[0].code).toBe("Serious");
    expect(evt.subject.reference).toBe("Patient/client-1");
    expect(evt.suspectEntity[0].instance.reference).toBe("Immunization/vax-1");
  });

  it("builds a valid FHIR R4 MeasureReport resource with percentage score", () => {
    const report = buildFhirMeasureReport({
      id: "mr-1",
      measureUrl: "https://vaxplan.org/Measure/dtp3-coverage",
      periodStart: "2026-01-01",
      periodEnd: "2026-03-31",
      organizationName: "District Health Office",
      groups: [{ code: "DTP3", display: "DTP3 Coverage", numerator: 450, denominator: 500 }],
    });
    expect(report.resourceType).toBe("MeasureReport");
    expect(report.group[0].measureScore.value).toBe(90);
    expect(report.group[0].measureScore.unit).toBe("%");
  });
});
