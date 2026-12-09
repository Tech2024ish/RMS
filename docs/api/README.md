# API

All public endpoints are versioned below `/api/v1/`.

| Area | Route |
| --- | --- |
| Authentication | `/auth/register/`, `/auth/token/`, `/auth/token/refresh/`, `/auth/me/`, `/auth/logout/`, `/auth/change-password/`, `/auth/password-reset/request/`, `/auth/password-reset/confirm/` |
| Restaurants | `/restaurants/` |
| Menu | `/menu/categories/`, `/menu/items/` |
| Tables | `/tables/` |
| Reservations | `/restaurants/{restaurant_id}/reservations/` |
| Orders and payments | `/restaurants/{restaurant_id}/orders/`, `/restaurants/{restaurant_id}/orders/{order_id}/payments/`, `/restaurants/{restaurant_id}/orders/{order_id}/payment-summary/` |
| Inventory | `/inventory/` |
| Reports | `/restaurants/{restaurant_id}/reports/financial-summary/`, `/payment-methods/`, `/order-statuses/`, `/outstanding-payments/` |
| Advanced analytics | `/restaurants/{restaurant_id}/analytics/sales-trends/`, `/top-selling-items/`, `/revenue-by-menu-item/`, `/payment-collection/`, `/performance-summary/` |
| CSV exports | See the reporting and analytics export endpoints below. |
| Audit trail | `/restaurants/{restaurant_id}/audit-events/` |

Register with `email`, `password`, and optional names. Obtain an access/refresh JWT pair with email and password; pass the access token as `Authorization: Bearer <access>`. Refresh tokens rotate and are blacklisted after use. Logout blacklists its submitted refresh token.

`/auth/me/` returns only safe user profile fields. Password changes and completed password resets revoke outstanding refresh tokens. Password-reset requests always return the same response, whether or not the email exists; delivery currently uses Django's configured email backend through the notification abstraction.

Inventory management is available under the restaurant-scoped routes below; the legacy unscoped `/inventory/` root remains a placeholder and does not expose tenant data. `/health/live` is process-only; `/health/ready` validates database connectivity.

Errors: a method a route does not support returns HTTP 405 with an `Allow` header (authentication is checked first, so anonymous requests get 401). Business-rule violations enforced by model guards (for example immutable payments and inventory units locked after stock movements) return HTTP 400 in the same shape as serializer validation errors. Unexpected server errors return HTTP 500 with a generic `detail` and are logged with the request ID.

Restaurant management endpoints are JWT-protected and scoped to the authenticated owner: `GET, POST /restaurants/` and `GET, PUT, PATCH, DELETE /restaurants/{id}/`. `DELETE` hard-deletes a restaurant only when nothing retained references it; if payments, reservations, inventory movements, or audit events exist, it returns HTTP 409 `restaurant_has_protected_history` and nothing is deleted. Deactivate such a restaurant with `PATCH {"is_active": false}` instead. Menu management follows the same ownership boundary with `/menu/categories/` and `/menu/items/`; optional query filters are `restaurant`, `category`, `active`, `available`, and `search` as applicable. `GET /restaurants/{id}/menu/` is public and returns only active restaurant categories and available items.

`GET /restaurants/workspaces/` (JWT, read-only, paginated) lists every restaurant the caller owns or is a member of, each with the caller's `role` (`owner`, `manager`, or `staff`). It grants no extra access: owner-only CRUD on `/restaurants/{id}/` and the role checks on operational endpoints are unchanged.

Browser clients on other origins may call `/api/` only when their origin is listed in `DJANGO_CORS_ALLOWED_ORIGINS` (development defaults to `http://localhost:5173` and `http://127.0.0.1:5173`). Credentialed CORS is not enabled; tokens travel in the `Authorization` header.

Restaurant membership is JWT-protected. Owners can list, add, update, and remove members through `/restaurants/{restaurant_id}/members/` and `/restaurants/{restaurant_id}/members/{member_id}/`. Creation accepts either an existing `user_id` or the `email` of an existing account (case-insensitive), and either `manager` or `staff`; ownership cannot be assigned through this API. Managers may list members, while staff have no membership-management access.

Restaurant tables are JWT-protected under `/restaurants/{restaurant_id}/tables/` and `/restaurants/{restaurant_id}/tables/{table_id}/`. Tables have a restaurant-scoped `table_number`, positive `capacity`, and one of `available`, `occupied`, `reserved`, or `inactive` statuses. Owners and managers have full table CRUD access; staff are read-only. Table deletion is a hard delete when no reservation references the table; referenced tables are protected.

Reservations are JWT-protected under `/restaurants/{restaurant_id}/reservations/` and `/restaurants/{restaurant_id}/reservations/{reservation_id}/`. List filters are `status`, `date` (`YYYY-MM-DD`), and `table`; responses use the shared page-number pagination. Owners and managers can create, view, update, and cancel reservations. Staff can create and view but cannot modify or cancel. Creation defaults to `pending`; `DELETE` cancels without deleting the record. Overlapping pending/confirmed bookings for one table return HTTP 409, while cancelled bookings do not block availability. Reservation times must be future times, end after start, and party size cannot exceed an active table's capacity. The authenticated user is recorded as the customer; customer identity and restaurant are not client-assignable.

Orders are JWT-protected under `/restaurants/{restaurant_id}/orders/` and `/restaurants/{restaurant_id}/orders/{order_id}/`. Create an order with optional `table_id`, `reservation_id`, `notes`, and a non-empty `items` array containing `menu_item_id` and positive `quantity`. Restaurant, customer, prices, item snapshots, and totals are not client-controlled; guest orders have a null customer. Owners and managers can manage order status/notes and cancel. Staff can create and view orders and perform valid status transitions; staff cannot edit order notes or use the delete/cancel endpoint. Nested `/items/` supports adding an item; `/items/{item_id}/` supports quantity changes and removal. Item changes are allowed while pending or confirmed, and the order must retain at least one item. Filters include `status`, `table`, `reservation`, `customer`, `date_from`, and `date_to`; list results use shared page-number pagination. Totals use the stored historical item prices and equal the subtotal (no tax or charges are included). DELETE cancels without deleting the order. Status progression is pending → confirmed → preparing → ready → served → completed; cancellation is allowed through `ready`, and completed/cancelled orders are terminal.

Payments are internal records only; no real gateway requests or credentials are involved. Authenticated restaurant staff may record payments, and authorized restaurant users may list records and view an order's payment summary. Payment creation requires an `idempotency_key` UUID and records only positive amounts up to the locked outstanding balance. Payment records are immutable and retained for audit. Payment summaries expose the order total, paid total, outstanding total, and derived `unpaid`/`partially_paid`/`paid` state. See [payment domain](../domain/payments.md) for the financial rules.

Operational reports are read-only and require JWT authentication plus OWNER or MANAGER access to the specified restaurant; unauthorized or unknown restaurant IDs return 404. Each report requires `start_date` and `end_date` in `YYYY-MM-DD` format, inclusive in the configured Django timezone, with start on or before end. The financial summary and outstanding report select non-cancelled orders created within the range and derive paid/outstanding amounts from completed payment records as of request time. Payment-method totals/counts instead select completed payment events recorded within the range. Order-status breakdown includes every order status, including cancelled. Outstanding results use the shared page-number pagination (`page`, optional `page_size`) and stable newest-first ordering. Endpoints are:

- `GET /api/v1/restaurants/{restaurant_id}/reports/financial-summary/`
- `GET /api/v1/restaurants/{restaurant_id}/reports/payment-methods/`
- `GET /api/v1/restaurants/{restaurant_id}/reports/order-statuses/`
- `GET /api/v1/restaurants/{restaurant_id}/reports/outstanding-payments/`

Advanced analytics are read-only and follow the same OWNER/MANAGER authorization and restaurant isolation. Every endpoint requires `start_date` and `end_date` (`YYYY-MM-DD`), inclusive in the configured Django timezone; reversed ranges are rejected. `GET /restaurants/{restaurant_id}/analytics/sales-trends/` also requires `grouping=day|week|month`; periods with no orders are returned with zero metrics. Week periods start Monday and may begin before `start_date` to label the calendar week. To bound response size, daily ranges are limited to 366 buckets, weekly to 520, and monthly to 120. Trend financial values are calculated for non-cancelled orders created in each bucket; `paid_amount` and `outstanding_amount` are the current ledger balance for that order cohort, not payment events posted during that bucket.

`GET /restaurants/{restaurant_id}/analytics/top-selling-items/` accepts an optional `limit` from 1 to 50 (default 10), ordered by quantity then sales. `GET /restaurants/{restaurant_id}/analytics/revenue-by-menu-item/` uses shared page-number pagination. Both aggregate non-cancelled order items by the stored historical item name and menu-item reference; sales use stored `line_total`, not current menu prices. A deleted menu item remains reportable with a null `menu_item_id` and its historical name.

`GET /restaurants/{restaurant_id}/analytics/payment-collection/` reports completed payment events posted within the date range, including total amount, transaction count, average transaction amount, and the existing payment-method breakdown. `GET /restaurants/{restaurant_id}/analytics/performance-summary/` combines order-cohort metrics with payment-event metrics: `gross_sales`, order payment status counts, and `outstanding_amount` refer to non-cancelled orders created within the range (outstanding is current as of the report); `amount_collected` and `payment_transaction_count` refer to payments recorded within the range. Consequently those values need not reconcile when payment events occur outside the order cohort period. `average_order_value` is gross sales divided by the count of non-cancelled orders created in the range, rounded to two decimal places; an empty cohort returns `0.00`.

The existing `/restaurants/{restaurant_id}/reports/order-statuses/` already provides the Phase 10 revenue-by-status breakdown: each existing order status includes `order_count` and `total_order_value` (gross order value). No duplicate endpoint or status enumeration was added.

Inventory endpoints are JWT-protected and restaurant-scoped. Owners and managers can
create and update item metadata and record stock movements; staff can only read.
Unknown or unauthorized restaurant/item IDs return 404. Item lists support `active`
(`true`/`false`), `search`, and shared pagination. Movement history supports
`movement_type` and shared pagination. Inventory units are `each`, `g`, `kg`, `ml`,
or `l`; no unit conversion is performed. Movement types are `receipt`, `issue`,
`waste`, and `adjustment`. Receipts add quantity, issues/waste subtract the absolute
quantity supplied, and adjustments accept a signed delta. A movement that would
make the ledger balance negative is rejected. Movement actor and timestamp are
server-controlled; movement records cannot be edited or deleted.

- `GET, POST /api/v1/restaurants/{restaurant_id}/inventory/items/`
- `GET, PATCH /api/v1/restaurants/{restaurant_id}/inventory/items/{item_id}/`
- `GET, POST /api/v1/restaurants/{restaurant_id}/inventory/items/{item_id}/movements/`

Item responses include the balance derived from ledger movements. Item names are
unique within a restaurant. Items with history are archived via `is_active=false`;
their units cannot be changed once movements exist. Inventory is manually recorded
and is not automatically consumed by orders. The unscoped `GET /api/v1/inventory/`
route remains a 501 placeholder to avoid introducing an unscoped inventory API.

The audit trail is read-only and available at `GET /api/v1/restaurants/{restaurant_id}/audit-events/`.
It requires JWT authentication and OWNER or MANAGER access to the restaurant; STAFF and users
outside the restaurant receive the existing hidden-resource 404 behavior. Results are paginated,
newest first with a deterministic event-ID tie-breaker. Optional filters are `action`,
`resource_type`, `resource_id`, `actor` (user ID), `date_from`, and `date_to` (`YYYY-MM-DD`,
inclusive in the configured Django timezone). Events expose actor identity, action, resource type
and ID, timestamp, and safe structured metadata. There are no write endpoints for audit events.
Authentication security events are global and are intentionally not exposed through this
restaurant-scoped API. `action` accepts the controlled action identifiers documented in
[the audit domain](../domain/audit.md); `resource_type` accepts `restaurant_membership`,
`reservation`, `order`, `payment`, `inventory_item`, or `inventory_movement` for these scoped
events.

## Customer booking and ordering

Public, unauthenticated:

- `GET /api/v1/public/restaurants/` lists active restaurants (`id`, `name`, `description`, `address`, `phone`; optional `search`; paginated). No owner or team data is exposed.
- `GET /api/v1/public/restaurants/{restaurant_id}/availability/?date=YYYY-MM-DD&party_size=N` returns 30-minute start slots from 11:00 to 21:00 with `available` true when at least one active table seats the party for the 2-hour booking without overlapping a pending or confirmed reservation. Past slots are unavailable. Table identities are not exposed.
- `GET /api/v1/restaurants/{restaurant_id}/menu/` (existing) returns the public menu.

Any authenticated account acts as a customer under `/api/v1/me/`, scoped to its own records:

- `GET, POST /me/reservations/`: create with `restaurant_id`, `reservation_date`, `start_time`, `party_size` (1–50), and optional `notes`. The server books the smallest suitable free table for two hours through the same locked, overlap-checked reservation service as staff, and returns HTTP 409 `no_table_available` when nothing fits. Bookings start as `pending`.
- `GET, DELETE /me/reservations/{id}/`: `DELETE` cancels a pending or confirmed booking.
- `GET, POST /me/orders/`: create with `restaurant_id`, a non-empty `items` array, optional `notes`, and an optional `reservation_id` that must be one of the customer's own bookings at that restaurant. Prices and totals come from the menu. Orders start as `pending` in the restaurant's queue.
- `GET /me/orders/{id}/`.

Other customers' records return 404, and customers have no access to restaurant management endpoints. Staff reservation and order responses include `customer` (`email`, `name`, or `null` for walk-ins) so the team can contact the guest.

## CSV exports

Every export is a `GET` requiring JWT authentication and OWNER or MANAGER access to the URL's restaurant; unknown and unauthorized restaurant IDs return 404. Exports return UTF-8 `text/csv; charset=utf-8` with `Content-Disposition: attachment` and a deterministic filename containing the restaurant ID, report name, and date range. CSV uses stable headers, RFC-compatible quoting, and CRLF record separators. Dates use the same inclusive configured-timezone semantics and validation as the corresponding JSON endpoint. Financial values are fixed-point decimal strings; no values are converted through float.

| GET endpoint | Required/optional query parameters | CSV columns |
| --- | --- | --- |
| `/api/v1/restaurants/{restaurant_id}/reports/financial-summary/export/` | `start_date`, `end_date` | `metric,value` |
| `/api/v1/restaurants/{restaurant_id}/reports/payment-methods/export/` | `start_date`, `end_date` | `payment_method,total_amount_paid,transaction_count` |
| `/api/v1/restaurants/{restaurant_id}/reports/order-statuses/export/` | `start_date`, `end_date` | `status,order_count,total_order_value` |
| `/api/v1/restaurants/{restaurant_id}/reports/outstanding-payments/export/` | `start_date`, `end_date` | `order_id,status,created_at,customer_id,table_id,order_total,paid_total,outstanding_total,payment_status` |
| `/api/v1/restaurants/{restaurant_id}/analytics/sales-trends/export/` | `start_date`, `end_date`, `group_by` (day, week, or month) | `period,order_count,gross_sales,paid_amount,outstanding_amount` |
| `/api/v1/restaurants/{restaurant_id}/analytics/top-selling-items/export/` | `start_date`, `end_date`; optional `limit` 1–50 (default 10) | `menu_item_id,item_name,quantity_sold,gross_sales,order_count` |
| `/api/v1/restaurants/{restaurant_id}/analytics/revenue-by-menu-item/export/` | `start_date`, `end_date` | `menu_item_id,item_name,quantity_sold,gross_sales,order_count` |
| `/api/v1/restaurants/{restaurant_id}/analytics/payment-collection/export/` | `start_date`, `end_date` | `record_type,payment_method,transaction_count,total_amount_collected,average_payment_amount` |
| `/api/v1/restaurants/{restaurant_id}/analytics/performance-summary/export/` | `start_date`, `end_date` | `metric,value` |

All endpoints require `start_date` and `end_date` in `YYYY-MM-DD`; `start_date` must not exceed `end_date`. Sales trend exports preserve JSON bucket limits: 366 daily, 520 weekly, and 120 monthly buckets. The export parameter is named `group_by`; the JSON endpoint retains its existing `grouping` parameter. Trend exports retain zero-data periods. Top-selling exports retain the JSON ranking and limit. Revenue-by-menu-item exports include the complete date-filtered result set rather than only one JSON page, while preserving its database aggregation, historical names/line totals, and ordering. Outstanding-payment exports preserve newest-first order. Payment-collection CSV has a `summary` row followed by one `payment_method` row per existing method; average payment amount appears only on the summary row. Summary-style exports represent each metric on a separate row. Empty querysets still produce a header row.
