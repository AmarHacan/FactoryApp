/**
 * Access catalog (docs/03 §3a.2, FR-USR-014, 015): the one source of every view (tab or section) and operation
 * (action) per process. The database list (public.app_access_catalog) is generated from this file by
 * `npm run access:sql` and checked against the snapshot supabase/tests/access_catalog.expected.sql.
 *
 * Rules:
 * - A key is `<process>.<item>`. Never type a key inside a screen; use `AccessKey`, so typecheck catches typos.
 * - A new tab or operation gets an entry here in the same change. It is off in every role except Admin.
 * - Keys are never deleted: set `inactive: true` instead (FR-USR-014).
 * - An operation names the view it needs (`needs`).
 */

/**
 * `wider`: not a tab of its own; it widens another view (Pipe making › All machines, FR-ACC-008). It doesn't open the
 * process screen and isn't part of "Views all" in the roles list.
 */
export interface CatalogView { key: string; label: string; inactive?: boolean; wider?: boolean }
/** `danger`: shown in red in the access picker (Delete, FR-DEL-001). */
export interface CatalogOperation { key: string; label: string; needs: string; inactive?: boolean; danger?: boolean }
export type CatalogGroup = 'sales' | 'short_orders' | 'dispatch' | 'accounts' | 'analytics' | 'admin';
export interface CatalogProcess {
  id: string;
  name: string;
  /** Pipe making setup (Molds, Gauges, Manage machines): summarised as "setup" in the roles list. */
  setup?: boolean;
  /** A heading over the cards after the processes (Sales design rev 15, SAL-ACCESS-ROLE): the cards that share it sit under it. */
  group?: CatalogGroup;
  /** Admin features (FR-ACC-009): the card says what stays Admin only (adding and changing users or roles). */
  adminOnly?: boolean;
  /** A shorter name for the roles list summary ("Planner", FR-ACC-011). */
  short?: string;
  views: readonly CatalogView[];
  operations: readonly CatalogOperation[];
}

export const ACCESS_CATALOG = [
  {
    id: 'receiving', name: 'Receiving',
    views: [{ key: 'receiving.available', label: 'Available' }, { key: 'receiving.history', label: 'History' }],
    operations: [
      { key: 'receiving.receive_coil', label: 'Receive coil', needs: 'receiving.available' },
      // REC-001 (FR-REC-025, E1): edit a received coil with a reason; off by default.
      { key: 'receiving.edit', label: 'Edit', needs: 'receiving.available' },
      { key: 'receiving.delete', label: 'Delete', needs: 'receiving.available', danger: true },
    ],
  },
  {
    id: 'big_slitting', name: 'Big slitting',
    views: [
      { key: 'big_slitting.available', label: 'Available coils' },
      { key: 'big_slitting.inventory', label: 'Inventory' },
      { key: 'big_slitting.history', label: 'History' },
    ],
    operations: [
      { key: 'big_slitting.slit_coil', label: 'Slit coil', needs: 'big_slitting.available' },
      { key: 'big_slitting.edit', label: 'Edit', needs: 'big_slitting.inventory' },
      { key: 'big_slitting.delete', label: 'Delete', needs: 'big_slitting.inventory', danger: true },
    ],
  },
  {
    id: 'washing', name: 'Washing',
    views: [
      { key: 'washing.ready', label: 'Ready to wash' },
      { key: 'washing.in_washing', label: 'In washing' },
      { key: 'washing.inventory', label: 'Inventory' },
    ],
    operations: [
      { key: 'washing.start', label: 'Start washing', needs: 'washing.ready' },
      { key: 'washing.weigh_out', label: 'Weigh out', needs: 'washing.in_washing' },
      { key: 'washing.edit', label: 'Edit', needs: 'washing.inventory' },
      { key: 'washing.delete', label: 'Delete', needs: 'washing.inventory', danger: true },
    ],
  },
  {
    id: 'cold_rolling', name: 'Cold rolling',
    views: [
      { key: 'cold_rolling.ready', label: 'Ready to roll' },
      { key: 'cold_rolling.in_rolling', label: 'In rolling' },
      { key: 'cold_rolling.inventory', label: 'Inventory' },
    ],
    operations: [
      { key: 'cold_rolling.start', label: 'Start rolling', needs: 'cold_rolling.ready' },
      { key: 'cold_rolling.finish', label: 'Finish rolling', needs: 'cold_rolling.in_rolling' },
      { key: 'cold_rolling.edit', label: 'Edit', needs: 'cold_rolling.inventory' },
      { key: 'cold_rolling.delete', label: 'Delete', needs: 'cold_rolling.inventory', danger: true },
    ],
  },
  {
    id: 'small_slitting', name: 'Small slitting',
    views: [
      { key: 'small_slitting.available', label: 'Available coils' },
      { key: 'small_slitting.inventory', label: 'Inventory' },
      { key: 'small_slitting.history', label: 'History' },
    ],
    operations: [
      { key: 'small_slitting.slit_coil', label: 'Slit coil', needs: 'small_slitting.available' },
      { key: 'small_slitting.edit', label: 'Edit', needs: 'small_slitting.inventory' },
      { key: 'small_slitting.delete', label: 'Delete', needs: 'small_slitting.inventory', danger: true },
    ],
  },
  {
    id: 'pipe_making', name: 'Pipe making',
    views: [
      { key: 'pipe_making.my_machines', label: 'My machines' },
      { key: 'pipe_making.on_machine', label: 'On machine' },
      { key: 'pipe_making.inventory', label: 'Inventory' },
      // ACC-001 (FR-ACC-008): My machines lists every active machine, as for Admin.
      { key: 'pipe_making.all_machines', label: 'All machines', wider: true },
    ],
    operations: [
      { key: 'pipe_making.load_strip', label: 'Load strip', needs: 'pipe_making.my_machines' },
      { key: 'pipe_making.start_process', label: 'Start process', needs: 'pipe_making.my_machines' },
      { key: 'pipe_making.add_bundle', label: 'Add bundle', needs: 'pipe_making.my_machines' },
      { key: 'pipe_making.add_production', label: 'Add pipe production', needs: 'pipe_making.on_machine' },
      { key: 'pipe_making.end_complete', label: 'End & complete', needs: 'pipe_making.my_machines' },
      { key: 'pipe_making.edit', label: 'Edit', needs: 'pipe_making.inventory' },
      { key: 'pipe_making.delete', label: 'Delete', needs: 'pipe_making.inventory', danger: true },
    ],
  },
  {
    id: 'molds', name: 'Molds', setup: true,
    views: [{ key: 'molds.list', label: 'Molds list' }],
    operations: [
      { key: 'molds.edit', label: 'Add / edit molds', needs: 'molds.list' },
      { key: 'molds.delete', label: 'Delete', needs: 'molds.list', danger: true },
    ],
  },
  {
    id: 'gauges', name: 'Gauges', setup: true,
    views: [{ key: 'gauges.list', label: 'Gauges list' }],
    operations: [
      { key: 'gauges.edit', label: 'Add / edit gauges', needs: 'gauges.list' },
      { key: 'gauges.delete', label: 'Delete', needs: 'gauges.list', danger: true },
    ],
  },
  {
    // USR-008 (docs/38): Machines and Manage operators are one process; operators.assign keeps its key. The old view
    // operators.list left the registry: the database keeps it inactive with no grants (moved to machines.list).
    id: 'machines', name: 'Manage machines', setup: true,
    views: [{ key: 'machines.list', label: 'Machines list' }],
    operations: [
      { key: 'machines.edit', label: 'Add / edit machines', needs: 'machines.list' },
      { key: 'machines.set_mold_gauge', label: 'Set mold & gauge', needs: 'machines.list' },
      { key: 'operators.assign', label: 'Assign operators', needs: 'machines.list' },
      { key: 'machines.delete', label: 'Delete', needs: 'machines.list', danger: true },
    ],
  },
  // Sales (docs/41 FR-SAL-008): Sales orders and Approvals (SAL-002), Customers and Prices (SAL-001); then Short orders (SAL-002).
  {
    id: 'sales_orders', name: 'Sales orders', group: 'sales',
    views: [{ key: 'sales_orders.list', label: 'Orders' }],
    operations: [
      { key: 'sales_orders.edit', label: 'Create / edit order', needs: 'sales_orders.list' },
      { key: 'sales_orders.submit', label: 'Submit to CEO', needs: 'sales_orders.list' },
      // SAL-010 (FR-DSP-020): the notification for every dispatch, the Sales › Dispatches tab with every order's dispatches.
      { key: 'sales_orders.dispatch_alerts', label: 'Dispatches: notify & history', needs: 'sales_orders.list' },
      { key: 'sales_orders.delete', label: 'Delete', needs: 'sales_orders.list', danger: true },
    ],
  },
  {
    id: 'approvals', name: 'Approvals', group: 'sales',
    views: [{ key: 'approvals.pending', label: 'Pending' }, { key: 'approvals.approved', label: 'Approved' }],
    operations: [{ key: 'approvals.decide', label: 'Order Approve / Reject', needs: 'approvals.pending' }],
  },
  {
    id: 'customers', name: 'Customers', group: 'sales',
    views: [{ key: 'customers.list', label: 'Customers list' }],
    operations: [
      { key: 'customers.edit', label: 'Add / edit customers', needs: 'customers.list' },
      { key: 'customers.delete', label: 'Delete', needs: 'customers.list', danger: true },
    ],
  },
  {
    id: 'prices', name: 'Prices', group: 'sales',
    views: [{ key: 'prices.list', label: 'Prices list' }],
    operations: [{ key: 'prices.edit', label: 'Add / edit prices', needs: 'prices.list' }],
  },
  {
    id: 'short_orders', name: 'Short orders', group: 'short_orders',
    views: [{ key: 'short_orders.list', label: 'Short orders' }],
    operations: [],
  },
  // Dispatch (SAL-003, docs/41 FR-SAL-008, FR-DSP-006): its own card for a Dispatcher role. Cancelling a posted dispatch needs
  // dispatch.delete (DEL-003, docs/44 FR-DEL-010; was Admin only).
  {
    id: 'dispatch', name: 'Dispatch', group: 'dispatch',
    views: [{ key: 'dispatch.ready', label: 'Ready' }, { key: 'dispatch.dispatched', label: 'Dispatched' }],
    operations: [
      { key: 'dispatch.create', label: 'Create dispatch', needs: 'dispatch.ready' },
      { key: 'dispatch.post', label: 'Post dispatch', needs: 'dispatch.ready' },
      { key: 'dispatch.delete', label: 'Delete', needs: 'dispatch.dispatched', danger: true },
    ],
  },
  // Accounts (ACT-001, accounts-frd FR-ACT-001, B1): To invoice and Invoices tabs; Issue and Void. Off in every role, no back-fill.
  {
    id: 'accounts', name: 'Accounts', group: 'accounts',
    views: [{ key: 'accounts.to_invoice', label: 'To invoice' }, { key: 'accounts.invoices', label: 'Invoices' }],
    operations: [
      { key: 'accounts.issue', label: 'Issue invoice', needs: 'accounts.to_invoice' },
      { key: 'accounts.void', label: 'Void invoice', needs: 'accounts.invoices', danger: true },
    ],
  },
  // Analytics (docs/42 FR-ANL-001, 015; PROP-032): the Analytics tab; Export Excel comes with ANL-003.
  {
    id: 'analytics', name: 'Analytics', group: 'analytics',
    views: [{ key: 'analytics.view', label: 'Analytics' }],
    operations: [{ key: 'analytics.export', label: 'Export Excel', needs: 'analytics.view' }],
  },
  // Admin features (ACC-001, docs/03 FR-ACC-007–011): what was Admin only, as tick boxes for a CEO role. Adding and
  // changing users and roles stays Admin only (no operation keys).
  {
    id: 'users', name: 'Users', group: 'admin', adminOnly: true,
    views: [{ key: 'users.list', label: 'Users list' }],
    operations: [],
  },
  {
    id: 'roles', name: 'Roles', group: 'admin', adminOnly: true,
    views: [{ key: 'roles.list', label: 'Roles list' }],
    operations: [],
  },
  {
    id: 'opening_stock', name: 'Opening stock', group: 'admin',
    views: [{ key: 'opening_stock.list', label: 'Opening stock' }],
    operations: [
      { key: 'opening_stock.enter', label: 'Enter opening stock', needs: 'opening_stock.list' },
      { key: 'opening_stock.delete', label: 'Delete', needs: 'opening_stock.list', danger: true },
    ],
  },
  {
    id: 'slitting_planner', name: 'Slitting planner', group: 'admin', short: 'Planner',
    views: [{ key: 'slitting_planner.use', label: 'Slitting planner' }],
    operations: [],
  },
] as const satisfies readonly CatalogProcess[];

type Catalog = typeof ACCESS_CATALOG;
export type ProcessId = Catalog[number]['id'];
export type ViewKey = Catalog[number]['views'][number]['key'];
export type OperationKey = Catalog[number]['operations'][number]['key'];
export type AccessKey = ViewKey | OperationKey;

export interface CatalogRow {
  key: AccessKey;
  process: ProcessId;
  kind: 'section' | 'operation';
  label: string;
  needsKey: AccessKey | null;
  isActive: boolean;
  sort: number;
}

/** Every key as one flat list, in screen order (process, then views, then operations). */
export function catalogRows(catalog: readonly CatalogProcess[] = ACCESS_CATALOG): CatalogRow[] {
  const rows: CatalogRow[] = [];
  for (const process of catalog) {
    for (const view of process.views) {
      rows.push({ key: view.key as AccessKey, process: process.id as ProcessId, kind: 'section', label: view.label,
        needsKey: null, isActive: !view.inactive, sort: (rows.length + 1) * 10 });
    }
    for (const op of process.operations) {
      rows.push({ key: op.key as AccessKey, process: process.id as ProcessId, kind: 'operation', label: op.label,
        needsKey: op.needs as AccessKey, isActive: !op.inactive, sort: (rows.length + 1) * 10 });
    }
  }
  return rows;
}

export const ALL_KEYS: readonly AccessKey[] = catalogRows().filter((row) => row.isActive).map((row) => row.key);

/** The view an operation needs, or null for a view. */
export function neededView(key: AccessKey): AccessKey | null {
  return catalogRows().find((row) => row.key === key)?.needsKey ?? null;
}

/**
 * Admin features (FR-ACC-007, 008): the Admin features group and wider views (All machines). They are not part of
 * "every view" in the roles list, and the app's legacy mode (no roles in the database) doesn't give them.
 */
export function isAdminFeature(key: string): boolean {
  return (ACCESS_CATALOG as readonly CatalogProcess[]).some((process) =>
    (process.group === 'admin' && [...process.views, ...process.operations].some((item) => item.key === key))
    || process.views.some((view) => view.key === key && view.wider));
}

/** The process that lists the key (by membership: operators.assign belongs to Manage machines, USR-008). */
export function processOf(key: AccessKey): CatalogProcess {
  const found = (ACCESS_CATALOG as readonly CatalogProcess[]).find((process) =>
    process.views.some((view) => view.key === key) || process.operations.some((op) => op.key === key));
  if (!found) throw new Error(`Unknown access key ${key}`);
  return found;
}
