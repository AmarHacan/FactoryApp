/**
 * Query keys for the Pipe making settings lists (Molds, Gauges), in one module so each hooks file can reload the
 * other's list without importing it (R-67-1): gauge rows show the mold code, the mold form counts gauges.
 */
export const moldsQueryKeys = {
  all: ['molds'] as const,
  list: () => ['molds', 'list'] as const,
  readyWidths: () => ['molds', 'ready-widths'] as const,
};

export const gaugesQueryKeys = { all: ['gauges'] as const, list: () => ['gauges', 'list'] as const };
