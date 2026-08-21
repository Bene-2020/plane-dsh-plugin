import { describe, expect, it } from "vitest";
import {
  buildAdditionalContext,
  projectBindingAcknowledgeEventsToolName,
  projectBindingChangeToolName,
  projectBindingDeclineToolName,
  projectBindingGetBindingToolName,
  projectBindingListProjectsToolName,
  projectBindingRecordEventsToolName,
  projectBindingRestoreToolName,
  projectBindingToolName,
} from "./index.js";

describe("plane-native tool names (E4)", () => {
  it("exposes Plane tool names instead of ambient/Codex names", () => {
    expect(projectBindingListProjectsToolName).toBe("list_plane_projects");
    expect(projectBindingGetBindingToolName).toBe("get_plane_binding");
    expect(projectBindingToolName).toBe("bind_plane_project");
    expect(projectBindingChangeToolName).toBe("change_plane_binding");
    expect(projectBindingDeclineToolName).toBe("decline_plane_binding");
    expect(projectBindingRestoreToolName).toBe("restore_plane_binding");
    expect(projectBindingRecordEventsToolName).toBe("record_project_events");
    expect(projectBindingAcknowledgeEventsToolName).toBe("acknowledge_no_project_events");
  });

  it("builds unbound context with plane-native names and no ambient/Codex guidance", () => {
    const context = buildAdditionalContext({ eventName: "UserPromptSubmit", sessionId: "s1", turnId: "1", currentCwd: "/x" });
    expect(context).toContain("list_plane_projects");
    expect(context).not.toContain("mcp__ambient_project__");
    expect(context).not.toContain("open_project_panel");
    expect(context).not.toContain("codex_app__list_projects");
  });
});
