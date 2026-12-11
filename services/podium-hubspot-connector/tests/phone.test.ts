import { describe, expect, it } from "vitest";
import {
  nationalSearchDigits,
  phonesLikelyMatch,
} from "../src/phone.js";

describe("phone normalization", () => {
  it("strips US country code for HubSpot-style search", () => {
    expect(nationalSearchDigits("+1 (206) 555-0100")).toBe("2065550100");
    expect(nationalSearchDigits("12065550100")).toBe("2065550100");
    expect(nationalSearchDigits("2065550100")).toBe("2065550100");
  });

  it("matches equivalent formats", () => {
    expect(phonesLikelyMatch("+12065550100", "(206) 555-0100")).toBe(true);
    expect(phonesLikelyMatch("2065550100", "4255550199")).toBe(false);
  });

  it("returns null for empty / too-short values", () => {
    expect(nationalSearchDigits(null)).toBeNull();
    expect(nationalSearchDigits("123")).toBeNull();
  });
});
