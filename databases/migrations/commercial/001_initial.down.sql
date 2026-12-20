-- 001_initial.down.sql — Commercial Zone Rollback
DROP TABLE IF EXISTS inbox, outbox, commercial_audit_logs, commercial_settings,
  notification_preferences, notifications, support_tickets, enquiries,
  feedstock_supplier_deliveries, transporter_drivers, transporter_vehicles,
  shipments, invoices, credit_notes, refunds, payment_events, payments,
  reservations, order_status_history, order_items, orders, quotations,
  delivery_slots, sales_allocations, contracts, product_pricing, products,
  verification_documents, saved_addresses, login_history, user_sessions,
  memberships, users, organizations CASCADE;
