/** The subset of Telegram's runtime SDK used by the backend. */
declare module 'sdk' {
  export interface Database {
    get<Row>(sql: string, bindings?: Bindings): Promise<Row | null>;
    all<Row>(sql: string, bindings?: Bindings): Promise<Row[]>;
    run(sql: string, bindings?: Bindings): Promise<{ rowsAffected: number; lastInsertRowid: number; rows: Record<string, unknown>[] }>;
  }
  export type Bindings = Record<string, string | number | null | Uint8Array>;
  export const db: Database;
  export const api: {
    getChat(params: { chat_id: number }): Promise<{ bio?: string }>;
    getUserProfilePhotos(params: { user_id: number; limit: number }): Promise<{
      photos: { file_id: string; width: number; height: number; file_size?: number }[][];
    }>;
    getFileContent(fileId: string): Promise<Uint8Array>;
  };
  export function fetch(url: string, init: { method: string; headers: Record<string, string>; body: string }): Promise<{
    ok: boolean;
    json(): Promise<unknown>;
  }>;
  export class EndpointError extends Error {
    constructor(description: string, parameters?: Record<string, unknown>);
  }
}

declare module 'sdk/db' {
  interface Column {
    primaryKey(options?: { autoIncrement: boolean }): Column;
    unique(): Column;
    notNull(): Column;
    default(value: string | number): Column;
  }
  export function table<Columns extends Record<string, Column>>(
    name: string, columns: Columns, extras?: (columns: Columns) => Record<string, unknown>,
  ): Columns;
  export function integer(name: string): Column;
  export function text(name: string): Column;
  export function blob(name: string): Column;
  export function index(name: string): { on(...columns: Column[]): unknown };
}
