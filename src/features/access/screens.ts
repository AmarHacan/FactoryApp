import type { AccessKey, ProcessId } from './catalog.ts';

/**
 * Every signed-in screen and what opens it (FR-USR-017). access.test.mjs checks that each file in app/(app) is listed
 * here and wraps itself in the guard listed, so a new screen can't ship without deciding its access.
 * - process: any view of the process (RequireAccess process=…)
 * - op: one operation key (RequireAccess op=…)
 * - open: every signed-in user; the screen hides its own rows (Home, Settings)
 */
export type ScreenAccess =
  | { kind: 'process'; process: ProcessId }
  | { kind: 'op'; op: AccessKey }
  | { kind: 'anyOf'; name: keyof typeof SCREEN_PROCESSES }
  | { kind: 'open' };

/** Screens shared by several processes open with a view of any of them (RequireAccess anyOf). */
export const SCREEN_PROCESSES = {
  /** Sales: the Orders, Approvals and Customers tabs (docs/41 FR-SAL-010). */
  SALES_SCREEN: ['sales_orders', 'approvals', 'customers'],
  /** One order and the order editor: salespeople and the CEO (FR-SAL-016, 017, 020). */
  ORDER_SCREEN: ['sales_orders', 'approvals'],
  /** One dispatch and its challan: Dispatch users and those who see its order (FR-DSP-012, 013, FR-SAL-020); Accounts
   * reads it too (ACT-001, FR-DSP-013, B3). */
  DISPATCH_SCREEN: ['dispatch', 'sales_orders', 'approvals', 'accounts'],
  /** One size × gauge of the Future inventory: from Analytics or from Sales › Inventory (docs/42 FR-ANL-028, 035). */
  INVENTORY_SCREEN: ['analytics', 'sales_orders'],
} as const satisfies Record<string, readonly ProcessId[]>;

export const SCREEN_ACCESS: Record<string, ScreenAccess> = {
  dashboard: { kind: 'open' },
  settings: { kind: 'open' },
  // Notifications (docs/43 FR-NTF-005): everyone; each person sees only their own messages.
  notifications: { kind: 'open' },
  // Settings › Notifications (FR-NTF-010): everyone; the switches shown follow the person's ticks.
  'notification-settings': { kind: 'open' },
  // Activity (docs/44 FR-DEL-013): opened for one card; the screen wraps itself in that card's view (RequireAccess
  // process={card}), and the database checks it too.
  activity: { kind: 'open' },
  // Analytics (docs/42 FR-ANL-001): the tab, the Stock report and its lists, with the Analytics view.
  analytics: { kind: 'process', process: 'analytics' },
  'stock-report': { kind: 'process', process: 'analytics' },
  'yield-report': { kind: 'process', process: 'analytics' },
  'coil-yield': { kind: 'process', process: 'analytics' },
  'coil-yield-coil': { kind: 'process', process: 'analytics' },
  'production-report': { kind: 'process', process: 'analytics' },
  'production-process': { kind: 'process', process: 'analytics' },
  'machine-use': { kind: 'process', process: 'analytics' },
  'analytics-export': { kind: 'op', op: 'analytics.export' },
  'stock-sizes': { kind: 'process', process: 'analytics' },
  'stock-pipes': { kind: 'process', process: 'analytics' },
  // Future inventory (ANL-008, FR-ANL-025-030): row 8 of the Stock report; one size × gauge opens from it or from Sales.
  'future-inventory': { kind: 'process', process: 'analytics' },
  'future-strips': { kind: 'anyOf', name: 'INVENTORY_SCREEN' },
  // Sales › Inventory, Live and Future (FR-ANL-033-035): the Sales Orders view; no Analytics view needed.
  'sales-inventory': { kind: 'process', process: 'sales_orders' },
  // Admin features (ACC-001, FR-ACC-010): by key; Users and Roles open read-only without the Admin role (FR-ACC-009).
  roles: { kind: 'process', process: 'roles' },
  'role-edit': { kind: 'process', process: 'roles' },
  users: { kind: 'process', process: 'users' },
  'user-edit': { kind: 'process', process: 'users' },
  'opening-stock': { kind: 'process', process: 'opening_stock' },
  'opening-stock-add': { kind: 'op', op: 'opening_stock.enter' },
  'opening-stock-items': { kind: 'process', process: 'opening_stock' },
  'slitting-planner': { kind: 'process', process: 'slitting_planner' },
  molds: { kind: 'process', process: 'molds' },
  'mold-edit': { kind: 'process', process: 'molds' },
  gauges: { kind: 'process', process: 'gauges' },
  'gauge-edit': { kind: 'process', process: 'gauges' },
  'manage-machines': { kind: 'process', process: 'machines' },
  'machine-setup': { kind: 'process', process: 'machines' },
  'machine-edit': { kind: 'process', process: 'machines' },
  receiving: { kind: 'process', process: 'receiving' },
  'receive-coil': { kind: 'op', op: 'receiving.receive_coil' },
  // REC-001: a received coil's screen, and its Edit form (FR-REC-026, 027).
  'receiving-coil': { kind: 'process', process: 'receiving' },
  'receiving-edit': { kind: 'op', op: 'receiving.edit' },
  'big-slitting': { kind: 'process', process: 'big_slitting' },
  'big-slitting-operation': { kind: 'process', process: 'big_slitting' },
  'big-slitting-edit': { kind: 'op', op: 'big_slitting.edit' },
  'slitting-record': { kind: 'op', op: 'big_slitting.slit_coil' },
  washing: { kind: 'process', process: 'washing' },
  'washing-start': { kind: 'op', op: 'washing.start' },
  'washing-weigh': { kind: 'op', op: 'washing.weigh_out' },
  'washing-coil': { kind: 'process', process: 'washing' },
  'washing-edit': { kind: 'op', op: 'washing.edit' },
  rolling: { kind: 'process', process: 'cold_rolling' },
  'rolling-start': { kind: 'op', op: 'cold_rolling.start' },
  'rolling-finish': { kind: 'op', op: 'cold_rolling.finish' },
  'rolling-coil': { kind: 'process', process: 'cold_rolling' },
  'rolling-edit': { kind: 'op', op: 'cold_rolling.edit' },
  'small-slitting': { kind: 'process', process: 'small_slitting' },
  'small-slitting-operation': { kind: 'process', process: 'small_slitting' },
  'small-slitting-edit': { kind: 'op', op: 'small_slitting.edit' },
  'small-slitting-record': { kind: 'op', op: 'small_slitting.slit_coil' },
  'pipe-machine': { kind: 'op', op: 'pipe_making.my_machines' },
  'pipe-complete': { kind: 'op', op: 'pipe_making.end_complete' },
  'pipe-making': { kind: 'process', process: 'pipe_making' },
  'pipe-run': { kind: 'op', op: 'pipe_making.on_machine' },
  'pipe-size': { kind: 'op', op: 'pipe_making.inventory' },
  'pipe-bundle': { kind: 'op', op: 'pipe_making.inventory' },
  'pipe-bundle-edit': { kind: 'op', op: 'pipe_making.edit' },
  // Sales (docs/41): Orders · Approvals · Customers, each by its key (SAL-002).
  sales: { kind: 'anyOf', name: 'SALES_SCREEN' },
  'sales-order': { kind: 'anyOf', name: 'ORDER_SCREEN' },
  'order-edit': { kind: 'anyOf', name: 'ORDER_SCREEN' },
  'short-orders': { kind: 'process', process: 'short_orders' },
  'customer-edit': { kind: 'process', process: 'customers' },
  prices: { kind: 'process', process: 'prices' },
  'price-edit': { kind: 'process', process: 'prices' },
  'price-grid': { kind: 'process', process: 'prices' },
  'price-set': { kind: 'process', process: 'prices' },
  // Dispatch (docs/41 FR-DSP-006 to 014, SAL-003).
  dispatch: { kind: 'process', process: 'dispatch' },
  'dispatch-new': { kind: 'op', op: 'dispatch.create' },
  'dispatch-detail': { kind: 'anyOf', name: 'DISPATCH_SCREEN' },
  'dispatch-challan': { kind: 'anyOf', name: 'DISPATCH_SCREEN' },
  // Accounts (ACT-001, accounts-frd FR-ACT-001, 003–007): either Accounts view.
  accounts: { kind: 'process', process: 'accounts' },
  invoice: { kind: 'process', process: 'accounts' },
};

/** The guard JSX a screen file must contain for its entry (checked as text by the test). */
export function guardMarkup(entry: ScreenAccess): string | null {
  switch (entry.kind) {
    case 'process': return `<RequireAccess process="${entry.process}">`;
    case 'op': return `<RequireAccess op="${entry.op}">`;
    case 'anyOf': return `<RequireAccess anyOf={SCREEN_PROCESSES.${entry.name}}>`;
    case 'open': return null;
  }
}

/** Whether the signed-in user may open a screen now, by its entry above (the guard's rule; used before opening a link). */
export function canOpenScreen(name: string, access: { can: (key: AccessKey) => boolean; canProcess: (process: ProcessId) => boolean }): boolean {
  const entry = SCREEN_ACCESS[name];
  if (!entry) return false;
  switch (entry.kind) {
    case 'open': return true;
    case 'process': return access.canProcess(entry.process);
    case 'op': return access.can(entry.op);
    case 'anyOf': return SCREEN_PROCESSES[entry.name].some((process) => access.canProcess(process));
  }
}
