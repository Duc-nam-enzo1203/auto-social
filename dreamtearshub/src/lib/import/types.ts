export type ImportRowError = { row: number; message: string };

export type ImportState = {
  ok: boolean;
  error?: string;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: ImportRowError[];
  at: number;
};

export const emptyImportState: ImportState = { ok: false, total: 0, created: 0, updated: 0, skipped: 0, failed: 0, errors: [], at: 0 };
