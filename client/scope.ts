import { createContext, useContext } from "react";

/** 每个 workspace 面板独立一份浏览状态；全局 fallback 用 "global"。 */
export const VaultScopeContext = createContext("global");

export function useVaultScope(): string {
  return useContext(VaultScopeContext);
}
