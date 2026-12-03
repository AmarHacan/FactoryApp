import { supabase } from '@/src/lib/supabase';
import type { Candidate, Machine, MachineInput, MachineOperator, Person } from './machines-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

/**
 * Data access for Settings → Manage machines (docs/38). Every signed-in user can read machines, molds, gauges and
 * runs (RLS select); names of other users come from list_pipe_machine_people (Machines list, names only). Saving goes
 * only through save_pipe_machine, set_machine_setup, assign_pipe_operator and unassign_pipe_operator, which check the
 * operation keys and refuse an inactive machine (PROP-019).
 */
export class MachinesRepository {
  async listMachines(): Promise<Machine[]> {
    const [machines, runs, people] = await Promise.all([
      // The foreign keys are named: pipe_runs also links machines to molds and gauges.
      supabase.from('pipe_machines').select('id, name, note, is_active, '
        + 'mold:pipe_molds!pipe_machines_mold_id_fkey(id, code, width_mm, length_mm, strip_width_mm), '
        + 'gauge:pipe_gauges!pipe_machines_gauge_id_fkey(id, name, thickness_from_mm, thickness_to_mm)'),
      supabase.from('pipe_runs').select('machine_id, started_at').eq('status', 'in_process'),
      supabase.rpc('list_pipe_machine_people'),
    ]);
    if (machines.error) throw machines.error;
    if (runs.error) throw runs.error;
    if (people.error) throw people.error;

    type PersonRow = { machine_id: string; user_id: string; first_name: string | null; last_name: string | null; kind: string; at: string };
    const person = (row: PersonRow): Person => ({ userId: String(row.user_id), firstName: text(row.first_name), lastName: text(row.last_name) });
    const operators = new Map<string, MachineOperator[]>();
    const starters = new Map<string, Person>();
    for (const row of (people.data ?? []) as PersonRow[]) {
      const machineId = String(row.machine_id);
      if (row.kind === 'operator') operators.set(machineId, [...(operators.get(machineId) ?? []), { ...person(row), since: String(row.at) }]);
      else starters.set(machineId, person(row));
    }
    const running = new Map(((runs.data ?? []) as { machine_id: string; started_at: string }[])
      .map((row) => [String(row.machine_id), String(row.started_at)]));

    type Row = { id: string; name: string; note: string | null; is_active: boolean;
      mold: { id: string; code: string; width_mm: unknown; length_mm: unknown; strip_width_mm: unknown } | null;
      gauge: { id: string; name: string; thickness_from_mm: unknown; thickness_to_mm: unknown } | null };
    return ((machines.data ?? []) as unknown as Row[]).map((row) => {
      const id = String(row.id);
      const startedAt = running.get(id);
      return {
        id, name: String(row.name), note: text(row.note), isActive: Boolean(row.is_active),
        mold: row.mold ? {
          id: String(row.mold.id), code: String(row.mold.code), widthMm: text(row.mold.width_mm), lengthMm: text(row.mold.length_mm),
          stripWidthMm: String(row.mold.strip_width_mm),
        } : null,
        gauge: row.gauge ? {
          id: String(row.gauge.id), name: String(row.gauge.name), fromMm: String(row.gauge.thickness_from_mm), toMm: String(row.gauge.thickness_to_mm),
        } : null,
        run: startedAt ? { startedAt, startedBy: starters.get(id) ?? null } : null,
        operators: operators.get(id) ?? [],
      };
    });
  }

  /** FR-USR-012: active users with Pipe making › Load strip (needs Assign operators). */
  async listCandidates(): Promise<Candidate[]> {
    const { data, error } = await supabase.rpc('list_pipe_operator_candidates');
    if (error) throw error;
    type Row = { user_id: string; display_name: string; username: string; machine_ids: string[] | null; machine_names: string[] | null };
    return ((data ?? []) as Row[]).map((row) => ({
      userId: String(row.user_id), name: String(row.display_name), username: String(row.username),
      machineIds: (row.machine_ids ?? []).map(String), machineNames: (row.machine_names ?? []).map(String),
    }));
  }

  async saveMachine(input: MachineInput): Promise<string> {
    const { data, error } = await supabase.rpc('save_pipe_machine', {
      p_machine_id: input.id, p_name: input.name, p_note: input.note, p_is_active: input.isActive,
    });
    if (error) throw error;
    return String(data);
  }

  async setSetup(machineId: string, moldId: string | null, gaugeId: string | null): Promise<void> {
    const { error } = await supabase.rpc('set_machine_setup', { p_machine_id: machineId, p_mold_id: moldId, p_gauge_id: gaugeId });
    if (error) throw error;
  }

  async assign(userId: string, machineId: string): Promise<void> {
    const { error } = await supabase.rpc('assign_pipe_operator', { p_user_id: userId, p_machine_id: machineId });
    if (error) throw error;
  }

  async unassign(userId: string, machineId: string): Promise<void> {
    const { error } = await supabase.rpc('unassign_pipe_operator', { p_user_id: userId, p_machine_id: machineId });
    if (error) throw error;
  }
}
