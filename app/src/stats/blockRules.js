// Half-block rule change. Some pages used to count a block assist (HBLK) as a
// full block. From BLOCK_HALF_FROM on, an assist is worth 0.5 everywhere.
// Stats recorded before then keep the totals those pages already showed.
export const BLOCK_HALF_FROM = Date.UTC(2026, 11, 23, 6); // Dec 23 2026, midnight Central

export const usesHalfBlocks = (timestamp) => Number(timestamp) >= BLOCK_HALF_FROM;

// Block total for a stat row from the engine: solo = 1, assist = 0.5 (or 1 if
// it was recorded before the change).
export const blockTotal = (s) => s?.blk_tot ?? (s?.bs ?? 0) + (s?.ba ?? 0);
