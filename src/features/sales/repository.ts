import { supabase } from '@/src/lib/supabase';
import type { Customer, CustomerInput, Price } from './sales-logic';

const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

/**
 * Data access for Sales part 1 (docs/41 FR-SAL-003 to FR-SAL-008). The tables are closed to the app: every read and save
 * goes through a database function that checks the user's key (Customers list / Add / edit customers, Prices list /
 * Add / edit prices), so prices never reach a user without the Prices key (FR-SAL-024).
 */
export class SalesRepository {
  async listCustomers(): Promise<Customer[]> {
    const { data, error } = await supabase.rpc('list_customers');
    if (error) throw error;
    type Row = { id: string; code: string; name: string; city: string; address: string | null; phone: string; is_active: boolean };
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), code: String(row.code), name: String(row.name), city: String(row.city), address: text(row.address),
      phone: String(row.phone), isActive: Boolean(row.is_active),
    }));
  }

  /** Returns the customer's id and code (issued on add). */
  async saveCustomer(input: CustomerInput): Promise<{ id: string; code: string }> {
    const { data, error } = await supabase.rpc('save_customer', {
      p_customer_id: input.id, p_name: input.name.trim(), p_city: input.city.trim(), p_address: input.address.trim() || null,
      p_phone: input.phone.trim(), p_is_active: input.isActive,
    });
    if (error) throw error;
    const saved = data as { id: string; code: string };
    return { id: String(saved.id), code: String(saved.code) };
  }

  async listPrices(): Promise<Price[]> {
    const { data, error } = await supabase.rpc('list_pipe_prices');
    if (error) throw error;
    type Row = { id: string; mold_id: string; mold_code: string; mold_width_mm: unknown; mold_length_mm: unknown; gauge_id: string;
      gauge_name: string; rate_per_length: unknown; effective_from: string; replaced_from: string | null; is_active: boolean };
    return ((data ?? []) as Row[]).map((row) => ({
      id: String(row.id), moldId: String(row.mold_id), moldCode: String(row.mold_code), moldWidthMm: text(row.mold_width_mm),
      moldLengthMm: text(row.mold_length_mm), gaugeId: String(row.gauge_id), gaugeName: String(row.gauge_name),
      ratePerLength: String(row.rate_per_length), effectiveFrom: String(row.effective_from), replacedFrom: text(row.replaced_from),
      isActive: Boolean(row.is_active),
    }));
  }

  async savePrice(input: { id: string | null; moldId: string; gaugeId: string; ratePerLength: string; effectiveFrom: string; isActive: boolean }) {
    const { data, error } = await supabase.rpc('save_pipe_price', {
      p_price_id: input.id, p_mold_id: input.moldId, p_gauge_id: input.gaugeId, p_rate_per_length: input.ratePerLength,
      p_effective_from: input.effectiveFrom, p_is_active: input.isActive,
    });
    if (error) throw error;
    return String(data);
  }

  async taxRate(): Promise<string> {
    const { data, error } = await supabase.rpc('sales_tax_rate');
    if (error) throw error;
    return String(data);
  }

  async saveTaxRate(pct: string): Promise<string> {
    const { data, error } = await supabase.rpc('save_tax_rate', { p_pct: pct });
    if (error) throw error;
    return String(data);
  }
}
