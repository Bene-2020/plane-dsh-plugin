import { describe, expect, it } from "vitest";
import { Config } from "./config.js";

describe("plugin Config schema", () => {
  it("validates a fully-specified configuration object", () => {
    const config = Config({
      dbPath: "/tmp/ambient-test/ambient.sqlite",
      planeBaseUrl: "https://plane.test",
      workspaceSlug: "acme",
      planeMode: "fake",
      pollIntervalMs: 1000,
      autoCaptureDefault: false,
    });
    expect(config).toEqual({
      dbPath: "/tmp/ambient-test/ambient.sqlite",
      planeBaseUrl: "https://plane.test",
      workspaceSlug: "acme",
      planeMode: "fake",
      pollIntervalMs: 1000,
      autoCaptureDefault: false,
    });
  });

  it("fills defaults for omitted optional fields", () => {
    const config = Config({ workspaceSlug: "acme" });
    expect(config).toEqual({
      dbPath: "~/.dsh/plugins/ambient-project/ambient.sqlite",
      planeBaseUrl: "https://api.plane.so",
      workspaceSlug: "acme",
      planeMode: "sdk",
      pollIntervalMs: 5000,
      autoCaptureDefault: true,
    });
  });

  it("rejects a configuration missing the required workspaceSlug", () => {
    expect(() => Config({} as unknown as Parameters<typeof Config>[0])).toThrow();
  });

  it("rejects a configuration with an invalid planeMode value", () => {
    expect(() =>
      Config({ workspaceSlug: "acme", planeMode: "grpc" } as unknown as Parameters<typeof Config>[0]),
    ).toThrow();
  });

  it("rejects a configuration with a non-numeric pollIntervalMs", () => {
    expect(() =>
      Config({ workspaceSlug: "acme", pollIntervalMs: "fast" } as unknown as Parameters<typeof Config>[0]),
    ).toThrow();
  });
});
