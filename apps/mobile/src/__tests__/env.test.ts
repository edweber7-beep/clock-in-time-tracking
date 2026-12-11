import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
}));

vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: { apiUrl: "http://from-extra:3000" } } },
}));

describe("getApiBaseUrl", () => {
  const original = process.env.EXPO_PUBLIC_API_URL;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    if (original === undefined) {
      delete process.env.EXPO_PUBLIC_API_URL;
    } else {
      process.env.EXPO_PUBLIC_API_URL = original;
    }
  });

  it("prefers EXPO_PUBLIC_API_URL", async () => {
    process.env.EXPO_PUBLIC_API_URL = "http://localhost:4000/";
    const { getApiBaseUrl } = await import("@/config/env");
    expect(getApiBaseUrl()).toBe("http://localhost:4000");
  });

  it("falls back to app.json extra.apiUrl", async () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    const { getApiBaseUrl } = await import("@/config/env");
    expect(getApiBaseUrl()).toBe("http://from-extra:3000");
  });
});
