import type { Context } from "@deepseek-ai/cordis";
import { credentialRef } from "@deepseek-ai/dsh-credentials";

export const PLANE_API_KEY_REF = credentialRef("PLANE_API_KEY");

export async function resolvePlaneApiKey(ctx: Context) {
  return ctx.credentials.resolve(PLANE_API_KEY_REF);
}
