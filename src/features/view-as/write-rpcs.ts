/**
 * USR-011 (FR-USR-032): the database functions that change data. While viewing as another user the app sends none
 * of them (the server refuses them anyway, VIW01). Kept equal to the migrations by view-as.test.mjs: a new function
 * that writes must be added here.
 */
export const VIEW_AS_WRITE_RPCS: ReadonlySet<string> = new Set([
  'add_big_slitting_children', 'add_pipe_bundle', 'add_small_slitting_outputs', 'app_user_password_reset',
  'approve_order', 'assign_pipe_operator', 'big_slitting_complete_with_tolerance', 'big_slitting_next_waste_code',
  'cancel_dispatch', 'cancel_order', 'cancel_pipe_run', 'ceo_edit_order', 'close_order_short',
  'complete_big_slitting_operation', 'correct_pipe_bundle', 'create_app_user', 'delete_app_role', 'delete_app_user',
  'delete_record', 'edit_big_slitting', 'edit_pipe_bundle', 'edit_received_coil', 'edit_rolled_coil',
  'edit_small_slitting', 'edit_washed_coil', 'finish_pipe_run', 'finish_rolling', 'issue_invoice', 'load_pipe_strip',
  'mark_notifications_read', 'open_stock_delete', 'open_stock_save', 'open_stock_update', 'post_dispatch',
  'post_receiving_draft', 'push_claim', 'push_drop_tokens', 'push_set_url', 'register_app_user',
  'register_push_token', 'reject_order', 'remove_pipe_strip', 'remove_push_token', 'save_app_role', 'save_app_user',
  'save_customer', 'save_dispatch', 'save_order', 'save_pipe_gauge', 'save_pipe_machine', 'save_pipe_mold',
  'save_pipe_price', 'save_pipe_price_set', 'save_tax_rate', 'save_washing_weights', 'send_back_order',
  'set_app_user_active', 'set_machine_setup', 'set_notification_push', 'settings_delete',
  'small_slitting_next_waste_code', 'start_pipe_run', 'start_rolling', 'start_view_as', 'start_washing',
  'submit_order', 'unassign_pipe_operator', 'unload_pipe_strip', 'void_invoice',
]);

/** Writes that stay allowed while viewing: the Admin's own heartbeat (labelled by the server) and closing the view. */
export const VIEW_AS_ALLOWED: ReadonlySet<string> = new Set(['save_presence', 'end_view_as']);
