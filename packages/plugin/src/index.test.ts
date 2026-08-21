import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { Context } from "@deepseek-ai/cordis";
import type { Context as ContextType } from "@deepseek-ai/cordis";
import * as hostPlugin from "./index.js";
import type { Config } from "./config.js";
import { AmbientPanelGateway, apply } from "./index.js";
import { Config as ConfigSchema } from "./config.js";

/**
 * A1 RED — full-assembly integration test.
 *
 * The host plugin owns every unit (config, credentials, db, plane, tools,
 * context, prestep, hooks, worker, remote) but `apply()` currently only calls
 * `registerStorage`. This test pins the contract of the full assembly:
 *
 *   apply(ctx, config)
 *     -> ctx.effect(async () => { ... }, "ambient: runtime")
 *          - resolves credentials, builds the plane adapter + coordinator
 *          - registers tools (>= 1), listeners (session-start / pre-step /
 *            turn-stopping / session/disposed), and the AmbientPanelGateway
 *          - resolves to a disposer (storage.close)
 *     (+ a tolerated nested ctx.effect("ambient: outbox-worker"))
 */
function minimalConfig(): Config {
  return {
    planeMode: "fake",
    workspaceSlug: "acme",
    dbPath: ":memory:",
    planeBaseUrl: "https://api.plane.so",
    pollIntervalMs: 5000,
    autoCaptureDefault: true,
  };
}

describe("plugin assembly", () => {
  // Ambient stderr breadcrumbs must not pollute test output: silence
  // console.error for the whole suite and restore it afterwards.
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

  afterEach(() => {
    consoleError.mockClear();
  });

  afterAll(() => {
    consoleError.mockRestore();
  });

  it("exports the host Config schema and all services used by apply", () => {
    expect(hostPlugin.Config).toBe(ConfigSchema);
    expect(hostPlugin.inject).toEqual(["credentials", "tools"]);
  });

  it("mounts a partial config through the real Cordis lifecycle and fills defaults", async () => {
    const ctx = new Context();
    const tools = { register: vi.fn() };
    const credentials = {
      resolve: vi.fn(async () => ({ value: "sk-test", source: "test" })),
    };

    const credentialsFiber = await ctx.plugin({
      name: "test-credentials",
      apply(serviceCtx: ContextType) {
        return serviceCtx.provide(
          "credentials",
          credentials as unknown as ContextType["credentials"],
        );
      },
    });
    const toolsFiber = await ctx.plugin({
      name: "test-tools",
      apply(serviceCtx: ContextType) {
        return serviceCtx.provide("tools", tools as unknown as ContextType["tools"]);
      },
    });

    let ambientFiber: Awaited<ReturnType<typeof ctx.plugin>> | undefined;
    try {
      // This is intentionally the raw partial config a loader row supplies.
      // Cordis must use the namespace's exported Config schema before apply().
      ambientFiber = await ctx.plugin(hostPlugin, {
        workspaceSlug: "acme",
        planeMode: "fake",
        dbPath: ":memory:",
      } as unknown as Config);

      expect(ambientFiber.config).toEqual({
        dbPath: ":memory:",
        planeBaseUrl: "https://api.plane.so",
        workspaceSlug: "acme",
        planeMode: "fake",
        pollIntervalMs: 5000,
        autoCaptureDefault: true,
      });
      expect(tools.register).toHaveBeenCalledTimes(8);
      expect(ambientFiber.uid).not.toBeNull();
    } finally {
      if (ambientFiber) await ambientFiber.dispose();
      await toolsFiber.dispose();
      await credentialsFiber.dispose();
    }
  });

  it("apply wires the full runtime: runtime effect, tools, listeners, gateway", async () => {
    const effects: unknown[] = [];
    const listeners = new Map<string, unknown>();

    const effect = vi.fn((fn: () => unknown, _label?: string) => {
      effects.push(fn());
    });
    const on = vi.fn((event: string, listener: unknown) => {
      listeners.set(event, listener);
    });
    const toolsRegister = vi.fn();
    const plugin = vi.fn();
    const credentialsResolve = vi.fn(async () => ({ value: "sk-test", source: "test" }));
    const provide = vi.fn(() => () => {});
    const logger = { info: vi.fn(), error: vi.fn() };
    const ctx = {
      effect,
      on,
      tools: { register: toolsRegister },
      plugin,
      credentials: { resolve: credentialsResolve },
      reflect: { provide },
      logger,
    } as unknown as Context;

    apply(ctx, minimalConfig());

    // (1) A single 'ambient: runtime' effect owns the assembly lifecycle.
    expect(effect).toHaveBeenCalledWith(expect.any(Function), "ambient: runtime");

    // (1b) Startup breadcrumb logging: "applying" on entry plus "runtime ready"
    //      once the runtime effect resolves (>= 2 info lines).
    const execute = () => {
      const runtimeCall = effect.mock.calls.find((call) => call[1] === "ambient: runtime");
      expect(runtimeCall).toBeDefined();
      return runtimeCall![0] as () => Promise<unknown>;
    };

    // (2) Executing the (async) runtime effect wires tools, listeners, and the
    //     panel gateway, and resolves to a disposer (storage.close).
    const disposer = await execute()();

    expect(logger.info.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(logger.info).toHaveBeenCalledWith(
      "ambient: applying (planeMode=%s workspaceSlug=%s dbPath=%s planeBaseUrl=%s)",
      "fake",
      "acme",
      ":memory:",
      "https://api.plane.so",
    );
    expect(logger.info).toHaveBeenCalledWith(
      "ambient: runtime ready (tools + events + worker + gateway registered)",
    );

    // (1c) Stderr breadcrumb: the operator's terminal sees the apply entry.
    expect(
      consoleError.mock.calls.some(
        (call) => typeof call[0] === "string" && call[0].startsWith("ambient: applying"),
      ),
    ).toBe(true);

    expect(toolsRegister.mock.calls.length).toBeGreaterThanOrEqual(1);
    for (const event of ["agent/session-start", "agent/pre-step", "agent/turn-stopping", "session/disposed"]) {
      expect(on).toHaveBeenCalledWith(event, expect.any(Function));
    }
    expect(plugin.mock.calls.some((call) => call[0] === AmbientPanelGateway)).toBe(true);
    expect(typeof disposer).toBe("function");

    // Cleanup: dispose every captured effect (tolerating the nested
    // 'ambient: outbox-worker' effect) so no storage connection or timer leaks.
    for (const captured of effects) {
      if (captured instanceof Promise) {
        const resolved = await captured;
        if (typeof resolved === "function") resolved();
      } else if (typeof captured === "function") {
        captured();
      }
    }
    if (typeof disposer === "function") disposer();
  });

  it("logs 'ambient: runtime setup FAILED' and rethrows when credentials.resolve rejects", async () => {
    const effect = vi.fn((fn: () => unknown, _label?: string) => {
      return fn();
    });
    const on = vi.fn();
    const toolsRegister = vi.fn();
    const plugin = vi.fn();
    const credentialsResolve = vi.fn(async () => {
      throw new Error("boom");
    });
    const provide = vi.fn(() => () => {});
    const logger = { info: vi.fn(), error: vi.fn() };
    const ctx = {
      effect,
      on,
      tools: { register: toolsRegister },
      plugin,
      credentials: { resolve: credentialsResolve },
      reflect: { provide },
      logger,
    } as unknown as Context;

    // sdk mode drives the adapter through resolvePlaneApiKey -> credentials.resolve.
    apply(ctx, { ...minimalConfig(), planeMode: "sdk" });

    const runtimeCall = effect.mock.calls.find((call) => call[1] === "ambient: runtime");
    expect(runtimeCall).toBeDefined();
    const execute = runtimeCall![0] as () => Promise<unknown>;

    // The setup failure is logged with the breadcrumb message AND the effect
    // rejection is preserved (so cordis still surfaces the error).
    await expect(execute()).rejects.toThrow("boom");
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("ambient: runtime setup FAILED"),
      expect.anything(),
    );
    expect(
      consoleError.mock.calls.some(
        (call) =>
          typeof call[0] === "string" && call[0].includes("ambient: runtime setup FAILED"),
      ),
    ).toBe(true);
    expect(logger.info).toHaveBeenCalledWith(
      "ambient: applying (planeMode=%s workspaceSlug=%s dbPath=%s planeBaseUrl=%s)",
      "sdk",
      "acme",
      ":memory:",
      "https://api.plane.so",
    );
  });
});
