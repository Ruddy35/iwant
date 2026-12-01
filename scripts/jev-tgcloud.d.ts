// Narrow declarations for the operator-only script, pinned to @tgcloud/cli 0.2.0.
declare module '@tgcloud/cli/src/api/endpoints.js' {
  export function runFunction(token: string, module: string, sources: Record<string, string>, args: { key: string }, ctx: Record<string, never>): Promise<{ result: unknown }>
}

declare module '@tgcloud/cli/src/core/credentials.js' {
  export function peekToken(): string | null
}

declare module '@tgcloud/cli/src/utils/prompt.js' {
  export function askPassword(question: string): Promise<string | null>
  export function closePrompts(): void
}
