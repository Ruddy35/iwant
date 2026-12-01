/// <reference path="./jev-tgcloud.d.ts" />
declare module '@tgcloud/cli/src/api/endpoints.js' {
  export function runFunction(token: string, module: string, sources: Record<string, string>,
    args: Record<string, unknown>, ctx: Record<string, never>): Promise<{ result: unknown }>;
}
