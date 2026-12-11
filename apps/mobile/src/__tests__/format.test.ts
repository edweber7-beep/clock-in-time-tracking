import { describe, expect, it } from "vitest";
import { errorMessage, formatElapsed } from "@/utils/format";
import { ApiError } from "@/api/types";

describe("format helpers", () => {
  it("formats elapsed time", () => {
    const started = new Date(Date.now() - 90 * 60_000).toISOString();
    expect(formatElapsed(started)).toMatch(/^1h 3\d?m$/);
  });

  it("reads ApiError messages", () => {
    expect(errorMessage(new ApiError(403, "Outside geofence"))).toBe(
      "Outside geofence",
    );
  });
});
