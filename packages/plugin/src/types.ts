/**
 * Public JSON-safe wire types of the Ambient panel gateway. Generated Typert
 * artifacts (`./typert`, `./remote`) name these types at the wire boundary;
 * the `./types` subpath keeps them importable without pulling in the host
 * runtime half.
 */
export type { FailedBatch, PanelProject, PanelSummary } from "./remote.js";
