import type { Context } from "@deepseek-ai/cordis";
import type { PlaneAdapter } from "@ambient/plane";
import { EventCoordinator } from "@ambient/plane";
import { Config } from "./config.js";
import { openStorage, resolveDbPath } from "./db.js";
import { createPlaneAdapter } from "./plane.js";
import { resolvePlaneApiKey } from "./credentials.js";
import { registerTools } from "./tools.js";
import { registerContextInjection } from "./context.js";
import { registerPreStepInjection } from "./prestep.js";
import { registerAuditHooks } from "./hooks.js";
import { registerWorker } from "./worker.js";
import { AmbientPanelGateway } from "./remote.js";

export const name = "ambient-project";
export const inject = ["credentials", "tools"] as const;
export { Config } from "./config.js";
export { AmbientPanelGateway } from "./remote.js";

/**
 * Resolve the Plane adapter for the configured mode: fake mode uses the in
 * memory fake directly; sdk mode resolves PLANE_API_KEY through the injected
 * credentials service before building the real SDK adapter.
 */
async function createAmbientPlaneAdapter(ctx: Context, config: Config): Promise<PlaneAdapter> {
  if (config.planeMode === "fake") return createPlaneAdapter(config);
  const hit = await resolvePlaneApiKey(ctx);
  return createPlaneAdapter(config, hit?.value);
}

export function apply(ctx: Context, config: Config): void {
  console.error(
    "ambient: applying (planeMode=%s workspaceSlug=%s dbPath=%s planeBaseUrl=%s)",
    config.planeMode,
    config.workspaceSlug,
    resolveDbPath(config.dbPath),
    config.planeBaseUrl,
  );
  ctx.logger.info(
    "ambient: applying (planeMode=%s workspaceSlug=%s dbPath=%s planeBaseUrl=%s)",
    config.planeMode,
    config.workspaceSlug,
    config.dbPath,
    config.planeBaseUrl,
  );
  ctx.effect(
    async () => {
      try {
        const storage = openStorage(config);
        const plane = await createAmbientPlaneAdapter(ctx, config);
        const coordinator = new EventCoordinator(storage, plane);
        registerTools(ctx, { storage, plane, config });
        registerContextInjection(ctx, storage);
        registerPreStepInjection(ctx, storage);
        registerAuditHooks(ctx, storage);
        registerWorker(ctx, storage, coordinator, config);
        ctx.plugin(AmbientPanelGateway, { storage, coordinator });
        console.error("ambient: runtime ready (tools + events + worker + gateway registered)");
        ctx.logger.info("ambient: runtime ready (tools + events + worker + gateway registered)");
        return () => storage.close();
      } catch (error) {
        ctx.logger.error(
          "ambient: runtime setup FAILED: %s",
          error instanceof Error ? error.stack ?? error.message : String(error),
        );
        console.error(
          "ambient: runtime setup FAILED: %s",
          error instanceof Error ? error.stack ?? error.message : String(error),
        );
        throw error;
      }
    },
    "ambient: runtime",
  );
}
