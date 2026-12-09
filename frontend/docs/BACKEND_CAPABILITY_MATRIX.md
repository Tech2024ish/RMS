# Backend capability matrix (frontend spec, Phase 1)

What the Django API supports today, what the frontend shows, and where the two differ.
Sources: `docs/api/README.md`, `backend/config/urls.py`, `backend/domain/restaurants/permissions.py`
(`RestaurantRolePolicy`), `backend/domain/menu/*`, model enums. Checked 2026-12-08.

The frontend runs on an in-browser demo store (`src/data/store.jsx`) by default. With
`VITE_DATA_MODE=api` the business app uses the API through `src/data/gateway.js` (see the README).
Re-checked against the backend code on 2026-12-09: `docs/api/README.md` says authorized users may list
payments, but the views restrict listing and the summary to owners and managers; the table below
follows the code. Role rules in the frontend now mirror the backend through one file:
`src/config/permissions.js`. Change it whenever `RestaurantRolePolicy` changes.

## 1. Role permissions (verified against `RestaurantRolePolicy`)

| Capability | Owner | Manager | Staff | API |
| --- | :-: | :-: | :-: | --- |
| View / edit restaurant record | ✓ | – | – | `/restaurants/` (owner-scoped queryset) |
| Manage menu categories and items | ✓ | – | – | `/menu/categories/`, `/menu/items/` (owner only) |
| Read menu | ✓ | ✓ | ✓ | `GET /restaurants/{id}/menu/` (public: active categories, available items) |
| List members | ✓ | ✓ | – | `/restaurants/{id}/members/` |
| Add / change / remove members | ✓ | – | – | same; body takes `user_id` + `manager`/`staff` |
| View tables | ✓ | ✓ | ✓ | `/restaurants/{id}/tables/` |
| Create / edit / delete tables, change status | ✓ | ✓ | – | same |
| View / create reservations | ✓ | ✓ | ✓ | `/restaurants/{id}/reservations/` |
| Update / confirm / cancel reservations | ✓ | ✓ | – | same; `DELETE` cancels; overlap → HTTP 409 |
| View / create orders, valid status transitions | ✓ | ✓ | ✓ | `/restaurants/{id}/orders/` |
| Edit order notes, cancel orders | ✓ | ✓ | – | same; `DELETE` cancels |
| Record payments | ✓ | ✓ | ✓ | `POST /restaurants/{id}/orders/{oid}/payments/` (needs `idempotency_key` UUID) |
| List payments, payment summary | ✓ | ✓ | – | `GET …/payments/`, `GET …/payment-summary/` (`access="manage"`; staff get 404) |
| View inventory | ✓ | ✓ | ✓ | `/restaurants/{id}/inventory/items/` |
| Create items, record movements | ✓ | ✓ | – | same + `/movements/` |
| Reports, analytics, CSV export | ✓ | ✓ | – | `/reports/*`, `/analytics/*`, `*/export/` |
| Audit history | ✓ | ✓ | – | `/restaurants/{id}/audit-events/` (staff get 404) |

Enums the UI must use exactly:
- Tables: `available`, `occupied`, `reserved`, `inactive`
- Reservations: `pending`, `confirmed`, `cancelled`, `completed`
- Orders: `pending → confirmed → preparing → ready → served → completed`; cancel allowed up to `ready`
- Payment methods: `cash`, `mobile_money`, `card`, `bank_transfer`
- Inventory units: `each`, `g`, `kg`, `ml`, `l`; movement types: `receipt`, `issue`, `waste`, `adjustment`

Auth: JWT. `POST /auth/token/` (email, password) returns access (15 min default) + refresh (1 day,
rotated and blacklisted after use). `POST /auth/logout/` blacklists the refresh token. Pagination: page
number, `PAGE_SIZE` 25. Server time zone: UTC.

## 2. Gaps that block the frontend (need a backend decision)

| # | Gap | Impact | Suggested backend change |
| --- | --- | --- | --- |
| B1 | Managers and staff cannot discover their restaurant. `GET /restaurants/` returns only restaurants the user **owns**, and `/auth/me/` has no memberships. | A manager or staff member who signs in has no restaurant ID or role to work with. | Add memberships (restaurant id, name, role) to `/auth/me/`, or add `GET /auth/me/memberships/`. |
| B2 | Adding a member needs `user_id`, but nothing lets an owner look up a user. | The owner can't add anyone from the Team page. | Accept `email` on member creation, or add an invitation endpoint. |
| B3 | Restaurant detail is owner-only. | Managers and staff can't see the restaurant's name or contact details. | Expose a read-only restaurant summary to members (or include it in B1). |
| B4 | No currency field on the restaurant. | The spec asks for formatting in the restaurant's configured currency. | Add `currency` (ISO 4217) to the restaurant. |
| B5 | Dashboard has no staff-safe summary endpoint. Reports are owner/manager only. | The staff dashboard can only show counts from lists it may read. | Optional: an operational summary endpoint for all members. |

## 3. Frontend features with no API behind them

Per the spec ("do not invent API capabilities", "navigation must not show unavailable functionality as if it
were implemented"), these must be wired to new endpoints, hidden, or clearly marked before release:

- **Guest app** (`/eat/*`): discovery, listings, ratings, favourites, booking and ordering as a customer.
  The API records the authenticated user as the customer, but creating reservations and orders requires a
  restaurant membership, so guests can't book or order through it today. Only the public menu exists.
- **Platform admin console** (`/admin/*`): restaurants review, users, security events, system health,
  platform finance. No admin API exists.
- **User account types** (business, customer, admin): the backend has one user model with no `kind`.
- **Operating hours, listing settings, online orders toggle, restaurant review state, cuisine or type**:
  none are fields on `Restaurant` (only name, description, address, phone and is_active).
- **Email verification**: no endpoint. Password reset request and confirm do exist.

## 4. Spec items still open in the frontend

| Spec | Status |
| --- | --- |
| 7.1 Central API client (base URL, auth header, error normalisation, 401 refresh, 403/404 handling) | Done: `src/api/client.js`. |
| 7.2 Login, logout, token refresh, session expiry | Done in API mode for owners. Needs B1 for managers and staff. |
| 7.3 Types from real contracts | Project is JavaScript. Use JSDoc types or migrate to TypeScript (the spec recommends it but doesn't require it). |
| 3.1 / 7.4 Figures from the backend only | API mode reads totals, revenue and balances from the reports and analytics endpoints. Weekday/hour patterns are derived from the order list (no report provides them). |
| 12 Tests | No frontend test setup. Add Vitest + Testing Library, starting with the permissions map, API client and forms. |
| 2.4 / 4.2 Permission-aware navigation and actions | Done, mirrored in `src/config/permissions.js`. |
| 3.6 Reservation conflict and future-time rules | Mirrored in the demo store. The API's 409 must show the same message. |
