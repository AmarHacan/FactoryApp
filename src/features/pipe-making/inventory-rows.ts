import type { Bundle, InventoryBundle, ToleranceState } from './pipe-logic.ts';

/**
 * Pipe bundle rows as the database returns them, and their mapping to the screens' types (kept free of the Supabase
 * client so the mapping is unit-tested in pipe-making.test.mjs).
 */

export const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
export const one = <T>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);

export type BundleRow = { id: string; bundle_code: string; created_at: string; created_by: string; pipes_qty: number; weight_kg: unknown; run_id?: string;
  run?: { machine_id: string } | { machine_id: string }[] | null };
export const toBundle = (row: BundleRow): Bundle => ({
  id: String(row.id), code: String(row.bundle_code), createdAt: String(row.created_at), createdBy: String(row.created_by), pipes: Number(row.pipes_qty),
  weightKg: String(row.weight_kg),
});

// The mold and gauge (with the mold's size and the gauge's standard) are the copies made on the process at Start, or for
// an opening bundle (no process) the copies on the bundle itself (PROP-016 part 4; docs/39 FR-OPN-007).
export const SETUP_COLUMNS = 'mold_id, mold_code, mold_width_mm, mold_length_mm, gauge_id, gauge_name, std_weight_per_pipe_kg, std_weight_min_kg, '
  + 'std_weight_max_kg';
export type SetupCopy = { mold_id?: string | null; mold_code?: string | null; mold_width_mm?: unknown; mold_length_mm?: unknown;
  gauge_id?: string | null; gauge_name?: string | null; std_weight_per_pipe_kg?: unknown; std_weight_min_kg?: unknown; std_weight_max_kg?: unknown };
export type InventoryRun = SetupCopy & { id: string; status: InventoryBundle['runStatus']; waste_weight_kg?: unknown;
  machine: { name: string } | { name: string }[] | null };
export type InventoryRow = BundleRow & SetupCopy & { per_pipe_kg: unknown; tolerance_state: ToleranceState | null; corrected: boolean;
  is_opening?: boolean; pipes_left?: number; bundle_day?: string | null; run: InventoryRun | InventoryRun[] | null };
export const INVENTORY_SELECT = 'id, bundle_code, created_at, created_by, bundle_day, pipes_qty, weight_kg, per_pipe_kg, tolerance_state, corrected, '
  + `run:pipe_runs(id, status, ${SETUP_COLUMNS}, waste_weight_kg, machine:pipe_machines(name))`;
/** The bundle's own opening flag and copies (part 4); asked again without them until that part is applied. */
export const BUNDLE_OPENING_COLUMNS = `, is_opening, ${SETUP_COLUMNS}`;
/** Pipes left after dispatch (PROP-030, SAL-003); asked again without it until that migration is applied. */
export const PIPES_LEFT_COLUMN = ', pipes_left';
export const toInventory = (row: InventoryRow): InventoryBundle => {
  const run = one(row.run);
  const setup: SetupCopy = run ?? row;
  return {
    ...toBundle(row), perPipeKg: String(row.per_pipe_kg), tolerance: row.tolerance_state, corrected: Boolean(row.corrected),
    isOpening: row.is_opening === true, bundleDay: text(row.bundle_day),
    pipesLeft: row.pipes_left === undefined || row.pipes_left === null ? Number(row.pipes_qty) : Number(row.pipes_left),
    runId: run ? String(run.id) : null, runStatus: run?.status ?? null, machine: text(one(run?.machine ?? null)?.name),
    moldId: text(setup.mold_id), moldCode: text(setup.mold_code), moldWidthMm: text(setup.mold_width_mm), moldLengthMm: text(setup.mold_length_mm),
    gaugeId: text(setup.gauge_id), gaugeName: text(setup.gauge_name),
    standard: { stdKg: text(setup.std_weight_per_pipe_kg), minKg: text(setup.std_weight_min_kg), maxKg: text(setup.std_weight_max_kg) },
  };
};
