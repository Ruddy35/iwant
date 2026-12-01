// Management types used by the release adapter, pinned to @tgcloud/cli 0.2.0.
declare module '@tgcloud/cli/src/api/endpoints.js' {
  export interface CloudChange {
    kind: string
    status: string
    table: string
    column?: string
    index?: string
  }
  export interface MigrationPlan { db_changes?: CloudChange[] }
  export interface AssetEntry { size: number; hash: string }
  export interface StaticBundle {
    hash: string
    manifest: Record<string, AssetEntry>
    config: Record<string, unknown>
  }
  export interface CloudProject {
    revision: number
    canonical_modules: Record<string, string>
    static?: StaticBundle | null
  }
  export function getFiles(token: string): Promise<CloudProject>
  export function applyMigration(token: string, options: {
    schema: string
    apply?: string[]
    dry_run?: boolean
  }): Promise<MigrationPlan>
}

declare module '@tgcloud/cli/src/core/db-changes.js' {
  import type { CloudChange } from '@tgcloud/cli/src/api/endpoints.js'
  export function changeId(change: CloudChange): string
}

declare module '@tgcloud/cli/src/core/project-config.js' {
  export function parseStatic(setting: unknown): { source: string; config: Record<string, unknown> } | { remove: true } | null
  export function sameConfig(a: Record<string, unknown>, b: Record<string, unknown>): boolean
  export function stripJsonc(text: string): string
}

declare module '@tgcloud/cli/src/core/state.js' {
  export function loadState(): { last_known_revision: number | null }
}
