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
