import { describe, expect, it, vi } from "vitest";
import type { Context } from "@deepseek-ai/cordis";
import { credentialRef } from "@deepseek-ai/dsh-credentials";
import { resolvePlaneApiKey } from "./credentials.js";

describe("resolvePlaneApiKey", () => {
  const mockCtx = {
    credentials: {
      resolve: vi.fn(async () => ({ value: "secret", source: "test" })),
    },
  } as unknown as Context;

  it("returns the result of ctx.credentials.resolve", async () => {
    await expect(resolvePlaneApiKey(mockCtx)).resolves.toEqual({
      value: "secret",
      source: "test",
    });
  });

  it("resolves the PLANE_API_KEY credential reference", async () => {
    await resolvePlaneApiKey(mockCtx);
    expect(mockCtx.credentials.resolve).toHaveBeenCalledWith(credentialRef("PLANE_API_KEY"));
  });
});
