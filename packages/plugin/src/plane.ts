import { FakePlaneAdapter, PlaneSdkAdapter, type PlaneAdapter } from "@ambient/plane";
import type { Config } from "./config.js";

export function createPlaneAdapter(config: Config, apiKey?: string): PlaneAdapter {
  if (config.planeMode === "fake") return new FakePlaneAdapter();
  if (config.planeMode === "sdk") {
    if (!apiKey) throw new Error("PLANE_API_KEY is required: no API key was provided");
    return new PlaneSdkAdapter(config.planeBaseUrl, apiKey, config.workspaceSlug);
  }
  throw new Error(`Unsupported planeMode: ${String(config.planeMode)}`);
}

export default createPlaneAdapter;
