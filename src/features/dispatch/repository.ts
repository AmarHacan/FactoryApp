import { supabase } from '@/src/lib/supabase';
import type {
  DispatchDetail, DispatchOptions, DispatchRow, DispatchStatus, OrderDispatch, PhotoSide, ReadyOrder, SalesDispatchRow, Taken,
} from './dispatch-logic';
import { base64ToBytes, dispatchLinesPayload, PHOTO_BUCKET, photoPath } from './dispatch-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
const num = (value: unknown) => (value === null || value === undefined ? 0 : Number(value));
const numOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value));
type Json = Record<string, unknown>;
const sizeNames = (row: Json) => ({
  moldCode: String(row.mold_code), moldWidthMm: text(row.mold_width_mm), moldLengthMm: text(row.mold_length_mm), gaugeName: String(row.gauge_name),
});

/** The dispatch as save_dispatch / post_dispatch take it (FR-DSP-007 to 010). The total is the sum of the typed line
 * weights, worked out by the database (PROP-037); p_actual_kg is no longer read. */
export interface DispatchInput {
  id: string; orderId: string; date: string | null; vehicle: string; driver: string; frontPhoto: string | null;
  backPhoto: string | null; lines: { lineId: string; pipes: number; weightKg: string }[];
  /** FR-DSP-028; null when the server doesn't take it yet (L-45), so p_driver_phone is not sent. */
  driverPhone: string | null;
}
export interface DispatchResult { id: string; code: string; status: DispatchStatus; challanCode: string | null; orderStatus: string; taken: Taken[]; already: boolean }

const toResult = (data: unknown): DispatchResult => {
  const row = (data ?? {}) as Json;
  return {
    id: String(row.id), code: String(row.code), status: String(row.status) as DispatchStatus, challanCode: text(row.challan_code),
    orderStatus: String(row.order_status), already: Boolean(row.already),
    taken: ((row.taken ?? []) as Json[]).map((x) => ({ orderCode: String(x.order_code), pipes: num(x.pipes), moldCode: String(x.mold_code), gaugeName: String(x.gauge_name) })),
  };
};

const args = (input: DispatchInput) => ({
  p_dispatch_id: input.id, p_order_id: input.orderId, p_date: input.date, p_vehicle: input.vehicle.trim() || null,
  p_driver: input.driver.trim() || null, p_actual_kg: null, p_front: input.frontPhoto, p_back: input.backPhoto,
  p_lines: dispatchLinesPayload(input.lines),
  ...(input.driverPhone === null ? {} : { p_driver_phone: input.driverPhone.trim() || null }),
});

/**
 * Data access for Dispatch (docs/41 FR-DSP-006 to FR-DSP-014). The tables are closed to the app: every read and save is
 * a database function that checks the Dispatch keys and returns pipes and kg only, never money (FR-SAL-024). Truck
 * photos live in the private dispatch-photos bucket and are read through short-lived signed links.
 */
export class DispatchRepository {
  async listReady(): Promise<ReadyOrder[]> {
    const { data, error } = await supabase.rpc('list_dispatch_ready');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      orderId: String(row.order_id), orderCode: String(row.order_code), status: String(row.status), customerName: String(row.customer_name),
      customerCity: String(row.customer_city), requiredOn: String(row.required_on), draftId: text(row.draft_id), draftCode: text(row.draft_code),
      orderedPipes: num(row.ordered_pipes), sentPipes: num(row.sent_pipes), waitingPipes: num(row.waiting_pipes),
      lines: ((row.lines ?? []) as Json[]).map((line) => ({
        ...sizeNames(line), lineId: String(line.line_id), qtyPipes: num(line.qty_pipes), sentPipes: num(line.sent_pipes),
        lockedPipes: num(line.locked_pipes), lockedKg: text(line.locked_kg),
      })),
    }));
  }

  async listDispatches(): Promise<DispatchRow[]> {
    const { data, error } = await supabase.rpc('list_dispatches');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      id: String(row.id), code: String(row.code), status: String(row.status) as DispatchStatus, challanCode: text(row.challan_code),
      orderId: String(row.order_id), orderCode: String(row.order_code), customerName: String(row.customer_name), customerCity: String(row.customer_city),
      dispatchDate: text(row.dispatch_date), vehicleNo: text(row.vehicle_no), pipes: num(row.pipes), expectedKg: text(row.expected_kg),
      actualKg: text(row.actual_kg), postedAt: text(row.posted_at),
    }));
  }

  async options(orderId: string): Promise<DispatchOptions | null> {
    const { data, error } = await supabase.rpc('dispatch_options', { p_order_id: orderId });
    if (error) throw error;
    if (!data) return null;
    const row = data as Json;
    const draft = row.draft as Json | null;
    return {
      orderId: String(row.order_id), orderCode: String(row.order_code), status: String(row.status), customerName: String(row.customer_name),
      customerCity: String(row.customer_city), customerAddress: text(row.customer_address), customerPhone: String(row.customer_phone),
      today: String(row.today), nextChallan: String(row.next_challan), tolerancePct: text(row.tolerance_pct), releaseOnPost: row.release_on_post === true,
      driverPhoneOn: row.driver_phone_on === true,
      lines: ((row.lines ?? []) as Json[]).map((line) => ({
        ...sizeNames(line), lineId: String(line.line_id), moldId: String(line.mold_id), gaugeId: String(line.gauge_id), qtyPipes: num(line.qty_pipes),
        sentPipes: num(line.sent_pipes), releasedPipes: num(line.released_pipes), shortCancelledPipes: num(line.short_cancelled_pipes), lockedPipes: num(line.locked_pipes), inStock: num(line.in_stock), avgKgPerPipe: text(line.avg_kg_per_pipe),
        donors: ((line.donors ?? []) as Json[]).map((d) => ({ orderId: String(d.order_id), orderCode: String(d.order_code), pipes: num(d.pipes) })),
      })),
      draft: draft ? {
        id: String(draft.id), code: String(draft.code), dispatchDate: text(draft.dispatch_date), vehicleNo: text(draft.vehicle_no),
        driver: text(draft.driver), actualKg: text(draft.actual_kg), frontPhoto: text(draft.front_photo), backPhoto: text(draft.back_photo),
        lines: ((draft.lines ?? []) as Json[]).map((l) => ({ lineId: String(l.line_id), pipes: num(l.pipes), weightKg: text(l.weight_kg) })),
        driverPhone: text(draft.driver_phone),
      } : null,
    };
  }

  /** One dispatch, or null when it is gone or not visible to this user. */
  async get(id: string): Promise<DispatchDetail | null> {
    const { data, error } = await supabase.rpc('get_dispatch', { p_dispatch_id: id });
    if (error) throw error;
    if (!data) return null;
    const row = data as Json;
    return {
      id: String(row.id), code: String(row.code), status: String(row.status) as DispatchStatus, orderId: String(row.order_id),
      orderCode: String(row.order_code), orderStatus: String(row.order_status), customerName: String(row.customer_name),
      customerCity: String(row.customer_city), customerAddress: text(row.customer_address), customerPhone: String(row.customer_phone),
      dispatchDate: text(row.dispatch_date), vehicleNo: text(row.vehicle_no), driver: text(row.driver), expectedKg: text(row.expected_kg),
      actualKg: text(row.actual_kg), tolerancePct: text(row.tolerance_pct), frontPhoto: text(row.front_photo), backPhoto: text(row.back_photo),
      challanCode: text(row.challan_code), postedAt: text(row.posted_at), postedByName: text(row.posted_by_name), cancelledAt: text(row.cancelled_at),
      cancelledByName: text(row.cancelled_by_name), cancelReason: text(row.cancel_reason), moreTrucks: row.more_trucks === true,
      releasedPipes: num(row.released_pipes), shortPipes: numOrNull(row.short_pipes), closedOrder: row.closed_order === true,
      orderedPipes: num(row.ordered_pipes), shortCancelledPipes: num(row.short_cancelled_pipes), driverPhone: text(row.driver_phone),
      orderSentPipes: num(row.order_sent_pipes),
      sizes: ((row.sizes ?? []) as Json[]).map((z) => ({ ...sizeNames(z), lineId: String(z.line_id), ordered: num(z.ordered), ready: num(z.ready),
        loaded: num(z.loaded), released: num(z.released), kept: num(z.kept), short: num(z.short), shortCancelled: num(z.short_cancelled) })),
      lines: ((row.lines ?? []) as Json[]).map((line) => ({ ...sizeNames(line), lineId: String(line.line_id), pipes: num(line.pipes), expectedKg: text(line.expected_kg),
        weightKg: text(line.weight_kg), qtyPipes: num(line.qty_pipes), sentBefore: numOrNull(line.sent_before), balanceAfter: numOrNull(line.balance_after) })),
    };
  }

  async listForOrder(orderId: string): Promise<OrderDispatch[]> {
    const { data, error } = await supabase.rpc('list_order_dispatches', { p_order_id: orderId });
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      id: String(row.id), code: String(row.code), status: String(row.status) as DispatchStatus, challanCode: text(row.challan_code),
      dispatchDate: text(row.dispatch_date), pipes: num(row.pipes), actualKg: text(row.actual_kg), releasedPipes: num(row.released_pipes),
      shortPipes: numOrNull(row.short_pipes), moreTrucks: row.more_trucks === true, shortCancelledPipes: num(row.short_cancelled_pipes),
      invoiceCode: text(row.invoice_code), invoiceTotal: text(row.invoice_total),
    }));
  }

  /** Sales › Dispatches (FR-DSP-026): posted and cancelled, newest first. */
  async listSales(): Promise<SalesDispatchRow[]> {
    const { data, error } = await supabase.rpc('list_sales_dispatches');
    if (error) throw error;
    return ((data ?? []) as Json[]).map((row) => ({
      id: String(row.id), code: String(row.code), status: String(row.status) as DispatchStatus, challanCode: text(row.challan_code),
      orderId: String(row.order_id), orderCode: String(row.order_code), customerName: String(row.customer_name), dispatchDate: text(row.dispatch_date),
      postedAt: text(row.posted_at), loaded: num(row.loaded), ordered: num(row.ordered), released: num(row.released), short: numOrNull(row.short),
      moreTrucks: row.more_trucks === true, shortCancelled: num(row.short_cancelled),
    }));
  }

  async save(input: DispatchInput): Promise<DispatchResult> {
    const { data, error } = await supabase.rpc('save_dispatch', args(input));
    if (error) throw error;
    return toResult(data);
  }

  /** p_take_from: the orders whose locks the dispatcher confirmed taking (FR-DSP-009); posting again is safe. */
  async post(input: DispatchInput, takeFrom: string[], moreTrucks: boolean | null = null): Promise<DispatchResult> {
    // p_more_trucks only when the server has it (L-45): an older database would not find the function.
    const { data, error } = await supabase.rpc('post_dispatch', { ...args(input), p_take_from: takeFrom,
      ...(moreTrucks === null ? {} : { p_more_trucks: moreTrucks }) });
    if (error) throw error;
    return toResult(data);
  }

  async cancel(id: string, reason: string): Promise<DispatchResult> {
    const { data, error } = await supabase.rpc('cancel_dispatch', { p_dispatch_id: id, p_reason: reason.trim() || null });
    if (error) throw error;
    return toResult(data);
  }

  /** Stores a camera photo (JPEG, base64) under the dispatch; returns its path. */
  async uploadPhoto(dispatchId: string, side: PhotoSide, fileId: string, base64: string): Promise<string> {
    const path = photoPath(dispatchId, side, fileId);
    const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, base64ToBytes(base64), { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
    return path;
  }

  /** Short-lived links to show stored photos (the bucket is private). */
  async photoUrls(paths: string[]): Promise<Record<string, string>> {
    if (paths.length === 0) return {};
    const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
    if (error) throw error;
    const out: Record<string, string> = {};
    for (const item of data ?? []) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
    return out;
  }

  /** A stored photo as a data: URI, for the challan PDF (which can't fetch private links). */
  async photoDataUri(path: string): Promise<string | null> {
    const { data, error } = await supabase.storage.from(PHOTO_BUCKET).download(path);
    if (error || !data) return null;
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(data);
    });
  }
}
