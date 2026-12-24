import { describe, expect, it } from "vitest";
import { lexicons } from "../../src/generated/lexicons.js";

const ID = "tools.spec.event.lemma.encountered";
const record = (extra: object) => ({
  $type: ID,
  learnerDid: "did:plc:abc123",
  sourceId: "sent-1",
  hostEojeol: { eojeolSurface: "먹었다", eojeolOffset: 0 },
  hostLemma: { canonicalHeadword: "먹다" },
  outcome: "lookup",
  encounteredAt: "2026-12-01T00:00:00.000Z",
  ...extra,
});
const check = (extra: object) => () => lexicons.assertValidRecord(ID, record(extra));

describe("lexicon record shapes", () => {
  it("takes a candidate analysis with no freq", () => {
    expect(check({ candidateAnalyses: [{ candidatePatternId: "EF_1" }] })).not.toThrow();
  });

  it("takes confidence scaled by 10,000 and refuses a float or an out-of-range value", () => {
    expect(check({ confidence: 5000 })).not.toThrow();
    expect(check({ confidence: 0.5 })).toThrow("integer");
    expect(check({ confidence: 10001 })).toThrow("10000");
  });
});

describe("reader encounter records", () => {
  const base = {
    learnerDid: "did:plc:abc123",
    sourceId: "sent-1",
    hostEojeol: { eojeolSurface: "직원이", eojeolOffset: 2 },
    outcome: "auto_read",
    encounteredAt: "2026-12-01T00:00:00.000Z",
  };
  const provenance = {
    sessionId: "s1",
    docId: "d1",
    unitId: "u1",
    parseVersion: "v19",
    lexVersion: "2026-12",
    modelVersions: ["bibim@19"],
    visibleMs: 1200,
    firstVisibleAt: "2026-12-01T00:00:00.000Z",
  };

  it("takes a hanja record", () => {
    const r = { $type: "tools.spec.event.hanja.encountered", ...base, character: "職", hostEntryId: "aB3dE", headwordPosition: 0, provenance };
    expect(() => lexicons.assertValidRecord(r.$type, r)).not.toThrow();
    expect(() => lexicons.assertValidRecord(r.$type, { ...r, headwordPosition: 0.5 })).toThrow("integer");
  });

  it("takes an eojeol record with unit ids and an aggregate", () => {
    const r = {
      $type: "tools.spec.event.eojeol.encountered",
      ...base,
      surface: "직원이",
      chosenAnalysis: { candidatePatternId: "JKS_1" },
      unitIds: ["u1", "u2"],
      aggregate: { encounterCount: 3 },
    };
    expect(() => lexicons.assertValidRecord(r.$type, r)).not.toThrow();
    expect(() => lexicons.assertValidRecord(r.$type, { ...r, aggregate: { encounterCount: 0 } })).toThrow();
  });

  it("keeps provenance optional on existing encounter records and takes auto_read", () => {
    expect(check({ outcome: "auto_read" })).not.toThrow();
    expect(check({ provenance })).not.toThrow();
    expect(check({ provenance: { visibleMs: -1 } })).toThrow();
  });
});
