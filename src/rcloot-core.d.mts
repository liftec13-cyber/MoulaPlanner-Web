export interface RCLootRow {
  recipientName: string;
  itemName: string;
  itemId: number;
  reason: string;
  disenchant: boolean;
  classCode?: string | null;
  id?: string;
  compositionId?: string;
  batchId?: string;
}
export const LIMIT: number;
export function parseDiscord(raw: string): RCLootRow[];
export function compositionLabel(format: number, name: string): string;
export function rowKey(row: RCLootRow): string;
export function importIdentity(rows: RCLootRow[]): RCLootRow[];
