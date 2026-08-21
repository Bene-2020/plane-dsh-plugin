import Schema from "@deepseek-ai/schemastery";

export interface Config {
  dbPath: string;
  planeBaseUrl: string;
  workspaceSlug: string;
  planeMode: "sdk" | "fake";
  pollIntervalMs: number;
  autoCaptureDefault: boolean;
}

export const Config = Schema.object({
  dbPath: Schema.string().default("~/.dsh/plugins/ambient-project/ambient.sqlite"),
  planeBaseUrl: Schema.string().default("https://api.plane.so"),
  workspaceSlug: Schema.string().required(),
  planeMode: Schema.union(["sdk", "fake"]).default("sdk"),
  pollIntervalMs: Schema.number().default(5000),
  autoCaptureDefault: Schema.boolean().default(true),
});
