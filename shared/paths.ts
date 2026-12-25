/**
 * server / client / smoke 三方共用的纯路径函数。不 import Node、React Native 或 SDK 运行时。
 * 路径一律是 vault 内相对路径（/ 分隔）。
 */

/** 相对路径 → 笔记标题（basename 去 .md）。 */
export function noteTitle(filePath: string): string {
  return filePath.slice(filePath.lastIndexOf("/") + 1).replace(/\.md$/i, "");
}

/** 裸文件名索引键：小写 basename 去 .md。 */
export function basenameKey(filePath: string): string {
  return filePath.slice(filePath.lastIndexOf("/") + 1).replace(/\.md$/i, "").toLowerCase();
}

/** 候选排序：同目录优先，其次路径段数少优先。 */
export function rankCandidate(noteRelDir: string, candidate: string): number {
  const sameDir = noteRelDir !== "." && candidate.startsWith(`${noteRelDir}/`);
  return (sameDir ? 0 : 100) + candidate.split("/").length;
}
/** 工作区/项目快照里与路由有关的字段；null/缺省忽略。 */
export interface ProjectVaultHint {
  projectDisplayName?: string | null;
  projectRootPath?: string | null;
  directory?: string | null;
  name?: string | null;
}

const NOXYS_PROJECT = /(?:^|[^a-z0-9])noxys(?:$|[^a-z0-9])/i;
const NOXYS_VAULT = /(?:^|[\\/])noxys(?:[\\/]|$)/i;
const JSOYER_VAULT = /(?:^|[\\/])jsoyer(?:[\\/]|$)/i;

function matchesVault(entry: { path: string; label: string }, matcher: RegExp): boolean {
  return matcher.test(entry.path) || matcher.test(entry.label);
}

/**
 * 按项目选 vault：Noxys 项目 → Noxys vault；其他一切 → Jsoyer vault（第二大脑）。
 * 找不到对应 vault 时返回 null，由调用方回落到当前/首选项。
 */
export function pickVaultForProject(
  entries: readonly { path: string; label: string; exists: boolean }[],
  hint: ProjectVaultHint | null | undefined,
): string | null {
  const usable = entries.filter((entry) => entry.exists);
  if (hint) {
    const context = [hint.projectDisplayName, hint.projectRootPath, hint.directory, hint.name].filter(Boolean).join(" ");
    if (NOXYS_PROJECT.test(context)) {
      const noxys = usable.find((entry) => matchesVault(entry, NOXYS_VAULT));
      if (noxys) return noxys.path;
    }
  }
  const jsoyer = usable.find((entry) => matchesVault(entry, JSOYER_VAULT));
  return jsoyer?.path ?? null;
}
