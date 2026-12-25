import { useWorkspace, type PluginScreenProps, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { clampWidth } from "../shared/contracts";
import { pickVaultForProject } from "../shared/paths";
import { ColumnDivider, CommunityBanner, EmptyBlock, IconButton, type DragHandlers } from "./components/bits";
import { NoteListColumn } from "./components/NoteListColumn";
import { NoteReaderColumn } from "./components/NoteReaderColumn";
import { VaultColumn } from "./components/VaultColumn";
import { useVaults } from "./data";
import { useT } from "./i18n";
import { ObsidianSettingsScreen } from "./settings";
import { VaultScopeContext } from "./scope";
import { navigate, setUiState, useBrowsePersistence, useUiState } from "./store";
import { createStyles } from "./styles";

type ObsidianViewProps = Omit<PluginScreenProps, "params"> & {
  params?: Record<string, string>;
  workspaceId?: string;
};

function ObsidianView(props: ObsidianViewProps) {
  const { theme, layout } = props;
  const t = useT();
  const compact = layout.compact;
  const styles = useMemo(() => createStyles(theme, compact), [theme, compact]);
  const workspaceId = props.workspaceId ?? props.params?.workspaceId ?? "";
  const scope = workspaceId || "global";
  const { vault, notePath, vaultCollapsed, history, historyIndex, listCollapsed, vaultWidth, listWidth, communityDismissed } = useUiState(scope);
  const setVault = (value: string | null) => setUiState(scope, { vault: value });
  const setNotePath = (value: string | null) => setUiState(scope, { notePath: value });
  const setVaultCollapsed = (value: boolean) => setUiState(scope, { vaultCollapsed: value });
  const [showSettings, setShowSettings] = useState(false);
  // 拖拽期间宽度只放实例 local state，pointerup 才 commit 到共享 store（避免每 move 全屏幕重渲染）。
  const [drag, setDrag] = useState<{ kind: "vault" | "list"; width: number } | null>(null);
  const dragRef = useRef<{ kind: "vault" | "list"; start: number } | null>(null);
  const dragWidthRef = useRef<number | null>(null);
  function dividerHandlers(kind: "vault" | "list"): DragHandlers {
    return {
      onStart: () => {
        dragRef.current = { kind, start: kind === "vault" ? vaultWidth : listWidth };
      },
      onDelta: (dx) => {
        const current = dragRef.current;
        if (!current) return;
        const width = clampWidth(kind, current.start + dx);
        dragWidthRef.current = width;
        setDrag({ kind, width });
      },
      onEnd: () => {
        const width = dragWidthRef.current;
        dragRef.current = null;
        dragWidthRef.current = null;
        setDrag(null);
        if (width !== null) setUiState(scope, kind === "vault" ? { vaultWidth: width } : { listWidth: width });
      },
    };
  }
  const vaults = useVaults();
  const entries = vaults.data?.vaults ?? [];
  // Workspace-scoped panel：workspaceId 来自面板上下文，按项目路由 vault（Noxys 项目 → Noxys，否则 Jsoyer）。
  const workspace = useWorkspace(workspaceId);
  const preferredVault = useMemo(() => pickVaultForProject(entries, workspace), [entries, workspace]);
  // entriesKey 是 entries 的稳定摘要，避免每次渲染都跑效应。
  const entriesKey = entries.map((entry) => `${entry.path}:${entry.exists}`).join("|");
  useBrowsePersistence(scope, { entries, entriesKey, vaultsPending: vaults.isPending, preferredVault });

  function stepHistory(delta: number) {
    const alive = new Set(entries.filter((entry) => entry.exists).map((entry) => entry.path));
    let index = historyIndex;
    for (;;) {
      index += delta;
      if (index < 0 || index >= history.length) return;
      if (alive.has(history[index].vault)) break;
    }
    const entry = history[index];
    setUiState(scope, { historyIndex: index, vault: entry.vault, notePath: entry.notePath });
  }

  if (showSettings) {
    return <ObsidianSettingsScreen {...props} onBack={() => setShowSettings(false)} />;
  }

  const openSettings = () => setShowSettings(true);
  const selectVault = (next: string) => {
    setVault(next);
    setNotePath(null);
  };
  const selectNote = (next: string) => {
    if (vault !== null) navigate(scope, vault, next);
  };
  const openHit = (hitVault: string, hitPath: string) => navigate(scope, hitVault, hitPath);
  const backToNotes = () => setNotePath(null);
  const backToVaults = () => setVault(null);

  const vaultColumn = (
    <VaultColumn
      entries={entries}
      selected={vault}
      onSelect={selectVault}
      onOpenSettings={openSettings}
      onCollapse={compact ? undefined : () => setVaultCollapsed(true)}
      width={drag?.kind === "vault" ? drag.width : vaultWidth}
      styles={styles}
      isPending={vaults.isPending}
      isError={vaults.isError}
      error={vaults.error}
      onRetry={() => void vaults.refetch()}
    />
  );
  const readerProps = {
    onHistoryBack: () => stepHistory(-1),
    onHistoryForward: () => stepHistory(1),
    canBack: historyIndex > 0,
    canForward: historyIndex >= 0 && historyIndex < history.length - 1,
    onExpandVault: vaultCollapsed ? () => setVaultCollapsed(false) : undefined,
    onExpandList: listCollapsed ? () => setUiState(scope, { listCollapsed: false }) : undefined,
  };
  const listVisible = vault !== null && !listCollapsed;

  let body: ReactNode;
  if (!vaults.isPending && !vaults.isError && entries.length === 0) {
    body = (
      <View style={[styles.screen, { flexDirection: "column" }]}>
        <EmptyBlock text={t("reader.noVaults")} styles={styles}>
          <Pressable accessibilityRole="button" onPress={openSettings} style={styles.button}>
            <Text style={styles.buttonText}>{t("reader.openSettings")}</Text>
          </Pressable>
        </EmptyBlock>
      </View>
    );
  } else if (compact) {
    if (vault !== null && notePath !== null) {
      body = (
        <View style={styles.screen}>
          <NoteReaderColumn
            key={JSON.stringify([vault, notePath])}
            vault={vault}
            notePath={notePath}
            onBack={backToNotes}
            styles={styles}
            {...readerProps}
          />
        </View>
      );
    } else if (vault !== null) {
      body = (
        <View style={styles.screen}>
          <NoteListColumn
            vault={vault}
            selectedNote={notePath}
            onSelect={selectNote}
            onOpenHit={openHit}
            onBack={backToVaults}
            width={listWidth}
            styles={styles}
          />
        </View>
      );
    } else {
      body = <View style={styles.screen}>{vaultColumn}</View>;
    }
  } else {
    body = (
      <View style={styles.screen}>
        {vaultCollapsed ? null : vaultColumn}
        {vaultCollapsed ? null : <ColumnDivider handlers={dividerHandlers("vault")} styles={styles} />}
        {listVisible ? (
          <NoteListColumn
            vault={vault}
            selectedNote={notePath}
            onSelect={selectNote}
            onOpenHit={openHit}
            onExpandVault={vaultCollapsed ? () => setVaultCollapsed(false) : undefined}
            onCollapse={() => setUiState(scope, { listCollapsed: true })}
            width={drag?.kind === "list" ? drag.width : listWidth}
            styles={styles}
          />
        ) : null}
        {listVisible ? <ColumnDivider handlers={dividerHandlers("list")} styles={styles} /> : null}
        {vault !== null && notePath !== null ? (
          <NoteReaderColumn key={JSON.stringify([vault, notePath])} vault={vault} notePath={notePath} styles={styles} {...readerProps} />
        ) : (
          <View style={styles.readerColumn}>
            <View style={styles.toolbar}>
              {vaultCollapsed ? (
                <IconButton label={t("vault.expand")} onPress={() => setVaultCollapsed(false)} icon="Folder" styles={styles} />
              ) : null}
              {listCollapsed ? (
                <IconButton label={t("list.expand")} onPress={() => setUiState(scope, { listCollapsed: false })} icon="PanelLeftOpen" styles={styles} />
              ) : null}
            </View>
            <EmptyBlock text={t("reader.pickNote")} styles={styles} />
          </View>
        )}
      </View>
    );
  }

  return (
    <VaultScopeContext.Provider value={scope}>
      <View style={styles.screenOuter}>
        {communityDismissed ? null : (
          <CommunityBanner styles={styles} onDismiss={() => setUiState(scope, { communityDismissed: true })} />
        )}
        {body}
      </View>
    </VaultScopeContext.Provider>
  );
}

export function ObsidianWorkspacePanel(props: PluginWorkspacePanelProps) {
  return <ObsidianView {...props} params={props.params as Record<string, string>} workspaceId={props.workspaceId} />;
}

export function ObsidianScreen(props: PluginScreenProps) {
  return <ObsidianView {...props} />;
}