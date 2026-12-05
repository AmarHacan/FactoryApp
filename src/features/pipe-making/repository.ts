import { withOpeningColumns } from '@/src/features/opening/repository';
import { factoryDate } from '@/src/lib/factory-time';
import { supabase } from '@/src/lib/supabase';
import { storedToMilli } from '@/src/features/slitting/slitting-math';
import type {
  Bundle, BundleDetail, InventoryBundle, Leftover, MachineDay, OpenRun, PipeMachine, PipePerson, ReadyStrip, RunStrip, ToleranceState,
} from './pipe-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const one = <T>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);

type MoldRow = { id: string; code: string; width_mm: unknown; length_mm: unknown; strip_width_mm: unknown };
type GaugeRow = { id: string; name: string; thickness_from_mm: unknown; thickness_to_mm: unknown };
type MachineRow = { id: string; name: string; is_active: boolean; mold: MoldRow | null; gauge: GaugeRow | null };
type RunRow = { id: string; machine_id: string; status: 'waiting' | 'in_process'; started_at: string | null; started_by: string | null;
  std_weight_per_pipe_kg: unknown; std_weight_min_kg: unknown; std_weight_max_kg: unknown };
type RunStripRow = { id: string; run_id: string; strip_id: string; strip_code: string; seq: number; start_kg: unknown; used_kg: unknown;
  waste_kg: unknown; loaded_at: string; carried_over: boolean;
  strip?: { is_opening?: boolean } | { is_opening?: boolean }[] | null };
type CarryRow = { machine_id: string; strip_id: string; remaining_kg: unknown; created_at: string; picked_up_run_id: string | null;
  strip: { code: string; weight_kg: unknown } | { code: string; weight_kg: unknown }[] | null };
type BundleRow = { id: string; bundle_code: string; created_at: string; created_by: string; pipes_qty: number; weight_kg: unknown; run_id?: string;
  run?: { machine_id: string } | { machine_id: string }[] | null };
const toBundle = (row: BundleRow): Bundle => ({
  id: String(row.id), code: String(row.bundle_code), createdAt: String(row.created_at), createdBy: String(row.created_by), pipes: Number(row.pipes_qty),
  weightKg: String(row.weight_kg),
});

// The mold and gauge (with the mold's size and the gauge's standard) are the copies made on the process at Start.
type InventoryRun = { id: string; status: InventoryBundle['runStatus']; mold_id: string | null; mold_code: string | null; mold_width_mm: unknown;
  mold_length_mm: unknown; gauge_id: string | null; gauge_name: string | null; std_weight_per_pipe_kg: unknown; std_weight_min_kg: unknown;
  std_weight_max_kg: unknown; waste_weight_kg?: unknown; machine: { name: string } | { name: string }[] | null };
type InventoryRow = BundleRow & { per_pipe_kg: unknown; tolerance_state: ToleranceState | null; corrected: boolean;
  run: InventoryRun | InventoryRun[] | null };
const INVENTORY_SELECT = 'id, bundle_code, created_at, created_by, pipes_qty, weight_kg, per_pipe_kg, tolerance_state, corrected, '
  + 'run:pipe_runs(id, status, mold_id, mold_code, mold_width_mm, mold_length_mm, gauge_id, gauge_name, std_weight_per_pipe_kg, '
  + 'std_weight_min_kg, std_weight_max_kg, waste_weight_kg, machine:pipe_machines(name))';
const toInventory = (row: InventoryRow): InventoryBundle => {
  const run = one(row.run);
  return {
    ...toBundle(row), perPipeKg: String(row.per_pipe_kg), tolerance: row.tolerance_state, corrected: Boolean(row.corrected),
    runId: run ? String(run.id) : null, runStatus: run?.status ?? null, machine: text(one(run?.machine ?? null)?.name),
    moldId: text(run?.mold_id), moldCode: text(run?.mold_code), moldWidthMm: text(run?.mold_width_mm), moldLengthMm: text(run?.mold_length_mm),
    gaugeId: text(run?.gauge_id), gaugeName: text(run?.gauge_name),
    standard: { stdKg: text(run?.std_weight_per_pipe_kg), minKg: text(run?.std_weight_min_kg), maxKg: text(run?.std_weight_max_kg) },
  };
};

const toMachine = (row: MachineRow): PipeMachine => ({
  id: String(row.id), name: String(row.name), isActive: Boolean(row.is_active),
  mold: row.mold ? { id: String(row.mold.id), code: String(row.mold.code), widthMm: text(row.mold.width_mm), lengthMm: text(row.mold.length_mm),
    stripWidthMm: String(row.mold.strip_width_mm) } : null,
  gauge: row.gauge ? { id: String(row.gauge.id), name: String(row.gauge.name), fromMm: String(row.gauge.thickness_from_mm),
    toMm: String(row.gauge.thickness_to_mm) } : null,
});

/**
 * Data access for the Pipe making operator screens (docs/35 FR-PIP-016c, 019, 041). Reads use the RLS select grants;
 * every change goes through load_pipe_strip, start_pipe_run, unload_pipe_strip and remove_pipe_strip, which check the
 * operation keys and the caller's machine (PROP-021).
 */
export class PipeMakingRepository {
  /**
   * The caller's machines (Settings → Manage machines) with their open run, leftovers and today's bundles. Admin gets
   * every active machine without an assignment (PIP-035); the database lets Admin operate any machine
   * (private.pipe_require_operate).
   */
  async listMyMachines(userId: string, everyActive = false): Promise<MachineDay[]> {
    if (everyActive) return (await this.listMachineDays(null)).filter((day) => day.machine.isActive);
    const assigned = await supabase.from('pipe_machine_operators').select('machine_id').eq('user_id', userId);
    if (assigned.error) throw assigned.error;
    const ids = (assigned.data ?? []).map((row) => String(row.machine_id));
    return ids.length === 0 ? [] : this.listMachineDays(ids);
  }

  /** Machines (the given ones, or every machine for supervision) with their open run, leftovers and today's bundles. */
  async listMachineDays(ids: readonly string[] | null): Promise<MachineDay[]> {
    // The foreign keys are named: pipe_runs also links machines to molds and gauges.
    let machineQuery = supabase.from('pipe_machines').select('id, name, is_active, '
      + 'mold:pipe_molds!pipe_machines_mold_id_fkey(id, code, width_mm, length_mm, strip_width_mm), '
      + 'gauge:pipe_gauges!pipe_machines_gauge_id_fkey(id, name, thickness_from_mm, thickness_to_mm)');
    let runQuery = supabase.from('pipe_runs')
      .select('id, machine_id, status, started_at, started_by, std_weight_per_pipe_kg, std_weight_min_kg, std_weight_max_kg')
      .in('status', ['waiting', 'in_process']);
    let carryQuery = supabase.from('pipe_machine_carryover').select('machine_id, strip_id, remaining_kg, created_at, picked_up_run_id, '
      + 'strip:small_slitting_outputs(code, weight_kg)');
    let bundleQuery = supabase.from('pipe_bundles').select('id, bundle_code, created_at, created_by, pipes_qty, weight_kg, run:pipe_runs!inner(machine_id)')
      .eq('bundle_day', factoryDate(new Date()));
    if (ids) {
      machineQuery = machineQuery.in('id', ids);
      runQuery = runQuery.in('machine_id', ids);
      carryQuery = carryQuery.in('machine_id', ids);
      bundleQuery = bundleQuery.in('run.machine_id', ids);
    }
    const [machines, runs, carry, bundles] = await Promise.all([machineQuery, runQuery, carryQuery,
      bundleQuery.order('created_at', { ascending: false })]);
    for (const result of [machines, runs, carry, bundles]) if (result.error) throw result.error;

    const runRows = (runs.data ?? []) as RunRow[];
    const runIds = runRows.map((run) => run.id);
    const [strips, runBundles] = runIds.length === 0 ? [{ data: [], error: null }, { data: [], error: null }] : await Promise.all([
      // The strip's opening flag comes with PROP-016 part 3; asked again without it until then.
      withOpeningColumns((opening) => supabase.from('pipe_run_strips')
        .select(`id, run_id, strip_id, strip_code, seq, start_kg, used_kg, waste_kg, loaded_at, carried_over${opening}`)
        .in('run_id', runIds).is('removed_at', null).is('closed_at', null).order('seq'),
      ', strip:small_slitting_outputs(is_opening)'),
      supabase.from('pipe_bundles').select('id, run_id, bundle_code, created_at, created_by, pipes_qty, weight_kg').in('run_id', runIds).order('created_at'),
    ]);
    if (strips.error) throw strips.error;
    if (runBundles.error) throw runBundles.error;
    const runBundleRows = (runBundles.data ?? []) as BundleRow[];

    const carryRows = (carry.data ?? []) as unknown as CarryRow[];
    // A leftover's "since" is when the process that left it ended (the carry-over row was written then).
    const leftoverSince = new Map(carryRows.filter((row) => row.picked_up_run_id)
      .map((row) => [`${row.picked_up_run_id}:${row.strip_id}`, String(row.created_at)]));
    const toStrip = (row: RunStripRow): RunStrip => ({
      id: String(row.id), stripId: String(row.strip_id), code: String(row.strip_code), seq: Number(row.seq),
      startKg: String(row.start_kg), usedKg: String(row.used_kg), wasteKg: String(row.waste_kg), loadedAt: String(row.loaded_at),
      leftoverSince: row.carried_over ? leftoverSince.get(`${row.run_id}:${row.strip_id}`) ?? String(row.loaded_at) : null,
      isOpening: one(row.strip ?? null)?.is_opening === true,
    });
    const stripRows = (strips.data ?? []) as RunStripRow[];
    const runByMachine = new Map(runRows.map((run): [string, OpenRun] => [String(run.machine_id), {
      id: String(run.id), status: run.status, startedAt: text(run.started_at), startedBy: text(run.started_by),
      stdKg: text(run.std_weight_per_pipe_kg), minKg: text(run.std_weight_min_kg), maxKg: text(run.std_weight_max_kg),
      strips: stripRows.filter((row) => row.run_id === run.id).map(toStrip),
      bundles: runBundleRows.filter((row) => row.run_id === run.id).map(toBundle),
    }]));
    const leftovers = (machineId: string): Leftover[] => carryRows
      .filter((row) => row.machine_id === machineId && row.picked_up_run_id === null)
      .map((row) => {
        const strip = one(row.strip);
        return { stripId: String(row.strip_id), code: String(strip?.code ?? '—'), leftKg: String(row.remaining_kg),
          weightKg: String(strip?.weight_kg ?? row.remaining_kg), since: String(row.created_at) };
      });
    const bundleRows = (bundles.data ?? []) as unknown as BundleRow[];
    const bundlesOf = (machineId: string): Bundle[] => bundleRows
      .filter((row) => one(row.run ?? null)?.machine_id === machineId)
      .map(toBundle);

    return ((machines.data ?? []) as unknown as MachineRow[]).map(toMachine)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((machine) => ({ machine, run: runByMachine.get(machine.id) ?? null, leftovers: leftovers(machine.id), bundlesToday: bundlesOf(machine.id) }));
  }

  /** Every ready strip (available, not on a machine); each machine screen filters its own (FR-PIP-002). */
  async listReadyStrips(): Promise<ReadyStrip[]> {
    const { data, error } = await withOpeningColumns((opening) => supabase.from('small_slitting_outputs')
      .select(`id, code, thickness_mm, width_mm, weight_kg, remaining_kg${opening}, operation:small_slitting_operations(operation_date)`)
      .eq('output_type', 'strip').eq('status', 'available'), ', is_opening');
    if (error) throw error;
    type Row = { id: string; code: string; thickness_mm: unknown; width_mm: unknown; weight_kg: unknown; remaining_kg: unknown; is_opening?: boolean;
      operation: { operation_date: string } | { operation_date: string }[] | null };
    const rows = (data ?? []) as unknown as Row[];
    // Strips that were on a machine before (unloaded, or left over and unloaded): the machine they came back from.
    const back = rows.length === 0 ? { data: [], error: null } : await supabase.from('pipe_run_strips')
      .select('strip_id, loaded_at, run:pipe_runs(machine:pipe_machines(name))')
      .in('strip_id', rows.map((row) => row.id)).order('loaded_at', { ascending: false });
    if (back.error) throw back.error;
    type BackRow = { strip_id: string; run: { machine: { name: string } | { name: string }[] | null } | { machine: { name: string } | { name: string }[] | null }[] | null };
    const backFrom = new Map<string, string>();
    for (const row of (back.data ?? []) as unknown as BackRow[]) {
      const name = one(one(row.run)?.machine ?? null)?.name;
      if (name && !backFrom.has(String(row.strip_id))) backFrom.set(String(row.strip_id), String(name));
    }
    return rows.map((row) => ({
      id: String(row.id), code: String(row.code), thicknessMm: String(row.thickness_mm), widthMm: String(row.width_mm),
      weightKg: String(row.weight_kg), leftKg: String(row.remaining_kg ?? row.weight_kg),
      slitOn: String(one(row.operation)?.operation_date ?? ''), backFrom: backFrom.get(String(row.id)) ?? null, isOpening: row.is_opening === true,
    }));
  }

  /** Names of people in pipe records (PROP-022; any Pipe making view). */
  async listPeople(): Promise<PipePerson[]> {
    const { data, error } = await supabase.rpc('list_pipe_people');
    if (error) throw error;
    return ((data ?? []) as { user_id: string; first_name: string | null; last_name: string | null }[])
      .map((row) => ({ userId: String(row.user_id), firstName: text(row.first_name), lastName: text(row.last_name) }));
  }

  /** Inventory (FR-PIP-016): every saved bundle, newest first, with its process. */
  async listInventory(): Promise<InventoryBundle[]> {
    const { data, error } = await supabase.from('pipe_bundles').select(INVENTORY_SELECT).order('created_at', { ascending: false });
    if (error) throw error;
    return ((data ?? []) as unknown as InventoryRow[]).map(toInventory);
  }

  /** One bundle with its corrections and where a correction is booked (FR-PIP-016a, 016b). */
  async getBundle(bundleId: string): Promise<BundleDetail | null> {
    const [bundle, corrections] = await Promise.all([
      supabase.from('pipe_bundles').select(INVENTORY_SELECT).eq('id', bundleId).maybeSingle(),
      supabase.from('pipe_bundle_corrections')
        .select('corrected_at, corrected_by, old_pipes_qty, new_pipes_qty, old_weight_kg, new_weight_kg, reason').eq('bundle_id', bundleId),
    ]);
    if (bundle.error) throw bundle.error;
    if (corrections.error) throw corrections.error;
    if (!bundle.data) return null;
    const row = bundle.data as unknown as InventoryRow;
    const base = toInventory(row);
    const waste = one(row.run)?.waste_weight_kg;
    let leftMilli: number | null = null;
    if (base.runStatus === 'in_process' && base.runId) {
      const strips = await supabase.from('pipe_run_strips').select('start_kg, used_kg, waste_kg')
        .eq('run_id', base.runId).is('removed_at', null).is('closed_at', null);
      if (strips.error) throw strips.error;
      leftMilli = ((strips.data ?? []) as { start_kg: unknown; used_kg: unknown; waste_kg: unknown }[])
        .reduce((total, strip) => total + storedToMilli(String(strip.start_kg)) - storedToMilli(String(strip.used_kg)) - storedToMilli(String(strip.waste_kg)), 0);
    }
    type CorrectionRow = { corrected_at: string; corrected_by: string; old_pipes_qty: number; new_pipes_qty: number; old_weight_kg: unknown;
      new_weight_kg: unknown; reason: string };
    return {
      ...base, leftMilli, wasteMilli: waste === null || waste === undefined ? null : storedToMilli(String(waste)),
      corrections: ((corrections.data ?? []) as CorrectionRow[]).map((c) => ({
        at: String(c.corrected_at), by: String(c.corrected_by), oldPipes: Number(c.old_pipes_qty), newPipes: Number(c.new_pipes_qty),
        oldKg: String(c.old_weight_kg), newKg: String(c.new_weight_kg), reason: String(c.reason),
      })),
    };
  }

  async correctBundle(input: { bundleId: string; pipes: number; weightKg: string; reason: string; key: string }): Promise<void> {
    const { error } = await supabase.rpc('correct_pipe_bundle', {
      p_bundle_id: input.bundleId, p_pipes_qty: input.pipes, p_weight_kg: input.weightKg, p_reason: input.reason, p_idempotency_key: input.key,
    });
    if (error) throw error;
  }

  async loadStrip(stripId: string, machineId: string, idempotencyKey: string) {
    const { data, error } = await supabase.rpc('load_pipe_strip', { p_strip_id: stripId, p_machine_id: machineId, p_idempotency_key: idempotencyKey });
    if (error) throw error;
    const row = data as { run_strip_id: string; seq: number; status: 'waiting' | 'in_process' };
    return { runStripId: String(row.run_strip_id), seq: Number(row.seq), status: row.status };
  }

  async startRun(machineId: string, idempotencyKey: string): Promise<string> {
    const { data, error } = await supabase.rpc('start_pipe_run', { p_machine_id: machineId, p_idempotency_key: idempotencyKey });
    if (error) throw error;
    return String((data as { started_at: string }).started_at);
  }

  async unloadStrip(stripId: string): Promise<void> {
    const { error } = await supabase.rpc('unload_pipe_strip', { p_strip_id: stripId });
    if (error) throw error;
  }

  /** The last bundle number of today's factory day (0 before the first), for "This bundle gets …" (display only). */
  async lastBundleNo(): Promise<number> {
    const { data, error } = await supabase.from('pipe_bundle_day_counters').select('last_no').eq('day', factoryDate(new Date())).maybeSingle();
    if (error) throw error;
    return Number((data as { last_no: number } | null)?.last_no ?? 0);
  }

  async addBundle(input: { machineId: string; pipes: number; weightKg: string; key: string }): Promise<string> {
    const { data, error } = await supabase.rpc('add_pipe_bundle', {
      p_machine_id: input.machineId, p_pipes_qty: input.pipes, p_weight_kg: input.weightKg, p_idempotency_key: input.key,
    });
    if (error) throw error;
    return String((data as { bundle_code: string }).bundle_code);
  }

  async finishRun(input: { runId: string; rejected: number; reason: string | null; note: string | null; wasteKg: string;
    reference: string | null; remarks: string | null; key: string }): Promise<void> {
    const { error } = await supabase.rpc('finish_pipe_run', {
      p_run_id: input.runId, p_rejected_qty: input.rejected, p_rejection_reason: input.reason, p_rejection_note: input.note,
      p_waste_weight_kg: input.wasteKg, p_reference: input.reference, p_remarks: input.remarks, p_idempotency_key: input.key,
    });
    if (error) throw error;
  }

  async cancelRun(runId: string): Promise<void> {
    const { error } = await supabase.rpc('cancel_pipe_run', { p_run_id: runId });
    if (error) throw error;
  }

  async removeStrip(runStripId: string): Promise<void> {
    const { error } = await supabase.rpc('remove_pipe_strip', { p_run_strip_id: runStripId });
    if (error) throw error;
  }
}
