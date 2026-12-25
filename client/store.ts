import { useSettings } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { clampWidth, obsidianUiSettings } from "../shared/contracts";
import type { VaultEntry } from "../shared/contracts";

export interface HistoryEntry {
  vault: string;
  notePath: string;
}

/**
 * 每个 workspace scope 独立一份浏览状态（模块级 Map）：workspace-scoped 面板即使
 * 被 host 保留挂载，也不会互相覆盖 vault/笔记/展开状态。
 * 历史栈只记「打开笔记」，不持久化。
 */
export interface UiState {
  vault: string | null;
  notePath: string | null;
  vaultCollapsed: boolean;
  expanded: Record<string, string[]>;
  history: HistoryEntry[];
  historyIndex: number;
  listCollapsed: boolean;
  vaultWidth: number;
  listWidth: number;
  searchHistory: string[];
  communityDismissed: boolean;
}

function initialState(): UiState {
  return {
    vault: null,
    notePath: null,
    vaultCollapsed: false,
    expanded: {},
    history: [],
    historyIndex: -1,
    listCollapsed: false,
    vaultWidth: 200,
    listWidth: 320,
    searchHistory: [],
    communityDismissed: false,
  };
}

const states = new Map<string, UiState>();
const restoredScopes = new Set<string>();
const autoSelectedScopes = new Set<string>();
const pendingAnchors = new Map<string, { vault: string; notePath: string; heading: string }>();
const uiListeners = new Set<() => void>();

export function getUiState(scope: string): UiState {
  let state = states.get(scope);
  if (!state) {
    state = initialState();
    states.set(scope, state);
  }
  return state;
}

export function setUiState(scope: string, patch: Partial<UiState>) {
  states.set(scope, { ...getUiState(scope), ...patch });
  for (const listener of uiListeners) listener();
}

function subscribeUi(listener: () => void) {
  uiListeners.add(listener);
  return () => {
    uiListeners.delete(listener);
  };
}

export function useUiState(scope: string): UiState {
  return useSyncExternalStore(subscribeUi, () => getUiState(scope));
}

export function navigate(scope: string, vault: string, notePath: string, heading?: string | null) {
  const currentState = getUiState(scope);
  const current = currentState.history[currentState.historyIndex];
  if (!current || current.vault !== vault || current.notePath !== notePath) {
    const history = [...currentState.history.slice(0, currentState.historyIndex + 1), { vault, notePath }].slice(-50);
    setUiState(scope, { history, historyIndex: history.length - 1, vault, notePath });
  } else {
    setUiState(scope, { vault, notePath });
  }
  if (heading) pendingAnchors.set(scope, { vault, notePath, heading });
}

/**
 * 链接锚点一次性消费：匹配 vault/notePath 时，目标段 y 未就绪返回 null 等待（不清除）；
 * 就绪则清除并返回段索引；无匹配 heading 也清除（返回 -1），防残留日后误跳。
 */
export function consumeAnchor(
  scope: string,
  vault: string,
  notePath: string,
  headings: (string | null)[],
  isReady: (index: number) => boolean,
): number | null {
  const pending = pendingAnchors.get(scope);
  if (!pending || pending.vault !== vault || pending.notePath !== notePath) return null;
  const index = headings.indexOf(pending.heading);
  if (index >= 0 && !isReady(index)) return null;
  pendingAnchors.delete(scope);
  return index;
}

/** 浏览状态持久化：一次性恢复、无记忆时自动选 vault、项目偏好路由、失效回落、历史栈 prune、防抖串行写回。 */
export function useBrowsePersistence(scope: string, opts: { entries: VaultEntry[]; entriesKey: string; vaultsPending: boolean; preferredVault?: string | null }) {
  const { entries, entriesKey, vaultsPending, preferredVault = null } = opts;
  const { vault, notePath, vaultCollapsed, expanded, history, listCollapsed, vaultWidth, listWidth, searchHistory, communityDismissed } = useUiState(scope);
  const setVault = (value: string | null) => setUiState(scope, { vault: value });
  const setNotePath = (value: string | null) => setUiState(scope, { notePath: value });
  const ui = useSettings(obsidianUiSettings);
  const [restored, setRestored] = useState(restoredScopes.has(scope));
  const firstUsable = entries.find((entry) => entry.exists)?.path ?? null;

  // 进面板时一次性恢复上次的浏览状态；恢复完成前禁止自动选择覆盖记忆。
  useEffect(() => {
    if (restoredScopes.has(scope) || ui.status === "loading") return;
    const values =
      ui.status === "ready"
        ? ui.values
        : { vault: null, notePath: null, vaultCollapsed: false, expanded: {}, listCollapsed: false, vaultWidth: 200, listWidth: 320, searchHistory: [], communityDismissed: false };
    const history = values.vault !== null && values.notePath !== null ? [{ vault: values.vault, notePath: values.notePath }] : [];
    setUiState(scope, {
      vault: values.vault,
      notePath: values.notePath,
      vaultCollapsed: values.vaultCollapsed,
      expanded: values.expanded,
      listCollapsed: values.listCollapsed,
      vaultWidth: clampWidth("vault", values.vaultWidth),
      listWidth: clampWidth("list", values.listWidth),
      searchHistory: values.searchHistory,
      communityDismissed: values.communityDismissed,
      history,
      historyIndex: history.length - 1,
    });
    restoredScopes.add(scope);
    if (values.vault !== null) autoSelectedScopes.add(scope);
    setRestored(true);
  }, [scope, restored, ui]);

  // 只在没有记忆时自动选一个 vault；否则 compact 返回 vault 列表会被立刻弹回笔记列表。
  useEffect(() => {
    if (!restored || autoSelectedScopes.has(scope) || firstUsable === null) return;
    autoSelectedScopes.add(scope);
    setVault(firstUsable);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, restored, firstUsable]);

  // 项目路由：进入面板时根据 workspace/项目偏好选 vault（Noxys 项目 → Noxys，其余 → Jsoyer）。
  // 只在偏好变化时应用一次，不覆盖用户随后在 vault 列里的手动切换。
  const preferredApplied = useRef<string | null>(null);
  useEffect(() => {
    if (!restored || vaultsPending || preferredVault === null) return;
    if (preferredApplied.current === preferredVault) return;
    preferredApplied.current = preferredVault;
    if (!entriesKey.split("|").includes(`${preferredVault}:true`)) return;
    autoSelectedScopes.add(scope);
    setUiState(scope, { vault: preferredVault, notePath: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, restored, vaultsPending, preferredVault, entriesKey]);

  // 设置改动让已选 vault 失效时回落到第一个可用 vault，避免阅读区 stranded。
  useEffect(() => {
    if (!restored || vault === null || vaultsPending) return;
    if (entriesKey.split("|").includes(`${vault}:true`)) return;
    if (firstUsable !== null) {
      setVault(firstUsable);
      setNotePath(null);
    }
    // entriesKey 是 entries 的稳定摘要，避免每次渲染都跑效应。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, restored, vault, entriesKey, firstUsable, vaultsPending]);

  // 历史栈 prune 死 vault，避免 back/forward 落到已移除的库。
  useEffect(() => {
    if (!restored || vaultsPending) return;
    const alive = new Set(entries.filter((entry) => entry.exists).map((entry) => entry.path));
    const pruned = history.filter((entry) => alive.has(entry.vault));
    if (pruned.length === history.length) return;
    const currentKey = JSON.stringify([vault, notePath]);
    let index = pruned.findIndex((entry) => JSON.stringify([entry.vault, entry.notePath]) === currentKey);
    if (index < 0) index = pruned.length - 1;
    setUiState(scope, { history: pruned, historyIndex: index });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, restored, entriesKey, vaultsPending, history, vault, notePath]);

  // 浏览状态变化时写回 device 级设置。防抖合并连续变化，且在途串行：
  // 并发 save 会撞 revision，失败后 reload 拿新 revision 再由效应重试。
  // deps 用序列化字符串：ui 对象与 values 的对象身份每渲染都变，会把防抖 timer 饿死。
  // 历史栈不进 device 文档。
  const uiSaveInFlight = useRef(false);
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const uiReady = ui.status === "ready" ? ui : null;
  const uiValuesKey = JSON.stringify(uiReady?.values ?? null);
  const uiRevision = uiReady?.revision ?? "";
  useEffect(() => {
    if (!restored || uiReady === null) return;
    const next = { vault, notePath, vaultCollapsed, expanded, listCollapsed, vaultWidth, listWidth, searchHistory, communityDismissed };
    if (JSON.stringify(next) === uiValuesKey) return;
    const timer = setTimeout(() => {
      const current = uiRef.current;
      if (current.status !== "ready" || uiSaveInFlight.current) return;
      if (JSON.stringify(next) === JSON.stringify(current.values)) return;
      uiSaveInFlight.current = true;
      void current.save(next, current.revision).then((ok) => {
        uiSaveInFlight.current = false;
        if (!ok) void uiRef.current.reload();
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [restored, ui.status, uiValuesKey, uiRevision, vault, notePath, vaultCollapsed, expanded, listCollapsed, vaultWidth, listWidth, searchHistory, communityDismissed]);
}
