import { describe, expect, it } from "vitest";
import { FakePlaneAdapter, PlaneSdkAdapter } from "@ambient/plane";
import type { Config } from "./config.js";
import createPlaneAdapter from "./plane.js";

function config(overrides: Partial<Config> = {}): Config {
  return {
    dbPath: ":memory:",
    planeBaseUrl: "https://api.plane.so",
    workspaceSlug: "acme",
    planeMode: "sdk",
    pollIntervalMs: 5000,
    autoCaptureDefault: true,
    ...overrides,
  };
}

describe("createPlaneAdapter", () => {
  it("returns a FakePlaneAdapter in fake mode", () => {
    expect(createPlaneAdapter(config({ planeMode: "fake" }))).toBeInstanceOf(FakePlaneAdapter);
  });

  it("throws when sdk mode is requested without an API key", () => {
    expect(() => createPlaneAdapter(config({ planeMode: "sdk" }), undefined)).toThrow(/API key/i);
  });

  it("returns a PlaneSdkAdapter in sdk mode with an API key", () => {
    expect(createPlaneAdapter(config({ planeMode: "sdk" }), "sk-123")).toBeInstanceOf(PlaneSdkAdapter);
  });
});
