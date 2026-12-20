-- 001_initial.down.sql — Internal ERP Zone Rollback
DROP TABLE IF EXISTS inbox, outbox, erp_notifications, audit_logs, expenses,
  shift_handovers, staff_tasks, dispatch_records, maintenance_records,
  equipment, weighbridge_records, purchase_orders, suppliers,
  confirmed_commercial_orders, allocation_releases, physical_gas_inventory,
  inventory_ledger_entries, planned_shutdowns, production_batches,
  employee_login_history, employee_sessions, employees, plants CASCADE;
