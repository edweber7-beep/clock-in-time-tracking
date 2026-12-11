import { describe, expect, it } from "vitest";
import {
  isNativeMobileOs,
  punchClientHintFor,
  supportsDeviceGpsFor,
} from "@/utils/platformLogic";

describe("platform helpers", () => {
  it("treats iOS and Android as mobile with GPS", () => {
    expect(isNativeMobileOs("ios")).toBe(true);
    expect(isNativeMobileOs("android")).toBe(true);
    expect(supportsDeviceGpsFor("ios")).toBe(true);
    expect(punchClientHintFor("android")).toBe("mobile");
  });

  it("treats web / PC browser as no GPS with pc client", () => {
    expect(isNativeMobileOs("web")).toBe(false);
    expect(supportsDeviceGpsFor("web")).toBe(false);
    expect(punchClientHintFor("web")).toBe("pc");
  });
});
