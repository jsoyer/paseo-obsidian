import type { PluginClientContext } from "@getpaseo/plugin/client";
import { logoSvg } from "./client/logo";
import { messages } from "./client/i18n";
import { ObsidianWorkspacePanel } from "./client/reader";
import { ObsidianSettingsScreen } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    // Workspace-scoped panel: gets workspaceId from Paseo so vault routing follows the workspace project.
    client.addWorkspacePanel({
      id: "obsidian",
      title: messages.message("app.title"),
      icon: { svg: logoSvg },
      Component: ObsidianWorkspacePanel,
    }),
    client.addSettingsScreen({
      id: "obsidian-settings",
      title: messages.message("app.title"),
      icon: { svg: logoSvg },
      Component: ObsidianSettingsScreen,
    }),
    client.addCommandCenterItem({
      id: "open-obsidian-workspace",
      title: messages.message("app.openCommandWorkspace"),
      icon: { svg: logoSvg },
      context: "workspace",
      keywords: ["obsidian", "vault", "笔记", "文档", "markdown", "project", "projet"],
      onSelect(context) {
        context.workspaceLayout.open({ panelId: "obsidian" }, { placement: { type: "focused" } });
      },
    }),
  ];
  return () => {
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // host 已经在 teardown
      }
    }
  };
}
