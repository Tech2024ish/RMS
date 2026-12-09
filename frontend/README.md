# RestaurantOS — Frontend

The user interface for RestaurantOS, a multi-restaurant operations platform. It contains three separate experiences that share one design system:

| Experience | Entry | For |
| --- | --- | --- |
| Restaurant operations | `/business/sign-in` → `/app` | Owners, managers and staff |
| Guest app | `/eat` (browsing is public) | Customers discovering, ordering and booking |
| Platform console | `/admin/sign-in` → `/admin` | RestaurantOS administrators (never linked publicly) |

Also included: the marketing site (`/`), authentication and an 8-step business onboarding flow, and a living brand book at `/design-system`.

**Stack:** React 19, React Router 7, Vite and plain CSS. There are no UI, CSS, chart or icon libraries; icons and charts are hand-drawn SVG.

## Running it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run lint
```

The app runs entirely on demo data until the API is connected. The sign-in pages have a **Use demo** button, or you can enter one of these accounts:

| Experience | Email | Password |
| --- | --- | --- |
| Business (owner of 2 restaurants) | `owner@restaurantos.demo` | `demo1234` |
| Customer | `customer@restaurantos.demo` | `demo1234` |
| Administrator | `admin@restaurantos.demo` | `demo1234` |

Changes you make (orders, dishes, bookings, team) are saved in the browser's localStorage. **Admin › System preferences › Reset demo data** restores the original data.

## Project structure

```
src/
├── main.jsx                 Providers: router, theme, data, toasts
├── App.jsx                  Top-level routes, role guards, lazy-loaded experiences
├── config/routes.js         Home and sign-in paths per experience, demo accounts
├── styles/
│   ├── tokens.css           Design tokens: colour, type, spacing, radius, shadow (+ dark theme)
│   ├── base.css             Reset, typography and layout utilities
│   ├── components.css       Component styles (BEM-style classes)
│   └── layouts.css          App shell, auth, marketing and customer shells
├── components/
│   ├── ui/                  Design-system components (import from components/ui)
│   ├── charts/Charts.jsx    TrendChart, BarChart, DonutChart, RankedBars, Sparkline
│   ├── layout/              AppShell (business + admin), SiteHeader/Footer
│   ├── brand/Logo.jsx       Logo mark and wordmark
│   └── DateRange.jsx        Report date-range presets with comparison period
├── context/AppContexts.jsx  Theme, active restaurant (workspace) and customer cart
├── data/
│   ├── seed.js              Deterministic demo data, generated relative to today
│   ├── selectors.js         Read functions (one per future API endpoint)
│   └── store.jsx            DataProvider + write actions (one per future API endpoint)
├── features/
│   ├── marketing/           Landing page
│   ├── auth/                Sign-in ×3, registration, onboarding, recovery, verification
│   ├── business/            Dashboard, menu, tables, reservations, orders, payments,
│   │                        inventory, team, roles, reports, analytics, audit, settings
│   ├── customer/            Home, discovery, restaurant & menu, cart, checkout, booking,
│   │                        orders, reservations, favourites, profile
│   ├── admin/               Overview, restaurants, users, access, finance, monitoring, settings
│   ├── design-system/       Brand book and component reference
│   └── shared/              404
└── utils/                   Formatting, CSV export, class names, clock hook
```

Each feature folder owns its pages, its feature-only components and its stylesheet. Anything used by more than one experience lives in `components/` or `styles/`.

## Design system

The visual direction is **Ink & Claret**. The reasoning, palette, type scale, logo usage and every component (with all its states) are shown at `/design-system`.

- **Tokens** are CSS custom properties in `styles/tokens.css`. Change a colour there and it updates everywhere, including dark mode, which every screen supports.
- **Typography:** Fraunces for display moments only; Inter for the interface, with tabular numbers for data.
- **Status language:** `StatusBadge` maps every domain status (order, table, payment, stock, review) to one tone. Never pick a status colour by hand.
- **Components:** `Button`/`ButtonLink` (primary, secondary, tertiary, ghost, destructive, ink; sizes; loading), `Field` + inputs (accessible labels, hints and errors), `Modal`/`Drawer`/`ConfirmDialog` (focus trap, Escape to close), `DropdownMenu`, `Tabs`, `SegmentedControl`, `DataTable` (a table on desktop, record cards on mobile) with `Pagination`, `StatCard`, `Alert`, `EmptyState`, `Skeleton` and toasts via `useToast()`.
- **Forms** use `useForm(initial, schema({...}))` from `components/ui/Form.jsx`, with reusable `rules`.
- **Responsive:** checked at 1440, 1280, 768 and 390px. The sidebar becomes a drawer below 1024px, and the guest app gets a bottom tab bar below 768px.
- **Accessibility:** skip link, visible focus rings, labelled icon buttons, ARIA roles on tabs, menus, switches and dialogs, `prefers-reduced-motion`, and AA text contrast.

## Connecting the API

The app runs in one of two modes, chosen at build time (see `.env.example`; copy it to `.env.local`):

| `VITE_DATA_MODE` | What it does |
| --- | --- |
| `demo` (default) | Everything runs on the in-browser demo database. No backend needed. |
| `api` | Restaurant-team sign-in and the business app use the Django API. Pages never show demo records: features the API cannot serve yet are shown empty or marked as unavailable. |

In development `npm run dev` proxies `/api` and `/health` to `VITE_API_PROXY_TARGET` (default `http://localhost:8000`), because the Django API sends no CORS headers. For a deployment, serve the API from the same origin or set `VITE_API_BASE_URL` to its full URL (a different origin needs CORS on the backend).

### How data flows

```
screens ──► data/gateway.js ──► demo: data/store.jsx actions + data/selectors.js
                             └─► api:  api/services/* ──► api/client.js ──► Django
```

- `api/client.js` is the only HTTP client: JSON, Bearer token, one shared refresh on 401 (refresh tokens rotate and are blacklisted, so refreshes must never run in parallel), DRF errors normalised into `ApiError` (a `ValidationError`, so `attempt()` handles both modes), 204 handling and authenticated CSV downloads.
- `api/services/*` mirror the backend URL files; `api/adapters.js` maps responses onto the model the demo store already uses (record decimals stay strings, computed figures become numbers).
- `data/gateway.js` is what screens use: `useResource`-based read hooks (`useTables`, `useOrders`, `useMenu`, …) returning `{ data, loading, error, reload }`, and `useGateway()` for writes, which return promises in both modes (`await attempt(() => gateway.createTable(...))`).
- `components/ui/QueryState.jsx` renders the loading, error and retry states; `utils/useAsync.js` has `useQuery` and `useSubmit` (blocks double submits).
- Business screens read through the gateway. The guest app (`/eat`) and platform console (`/admin`) still read the demo database directly: the API has nothing for them yet.

### Backend behaviour the frontend relies on

- Hidden resources answer **404**, not 403: a 404 can mean "your role cannot see this".
- `GET /restaurants/` lists only restaurants the user **owns**, so in API mode only owners can open the workspace.
- Order transitions are `POST …/orders/:id/{confirm|prepare|ready|serve|complete}/`; cancelling is `PATCH status=cancelled` (owner/manager, refused once a payment exists).
- Payments need an `idempotency_key` UUID (one per payment attempt). Listing payments and the payment summary are **owner/manager only**.
- `/menu/*` is owner-only; other roles read `GET /restaurants/:id/menu/` (active categories, available dishes).
- Reservations filter by one `date` at a time and have no guest fields. Until they do, the team's bookings keep the guest on the first line of the notes (`Guest: Name · phone`).

### Endpoints the UI needs that the backend does not have yet

| Screen | Needed |
| --- | --- |
| Guest discovery, restaurant page | Public restaurant list/detail with cuisine, photo, rating, hours (`GET /public/restaurants/`) |
| Booking | Availability for date + party size (`GET /public/restaurants/:id/availability/`) |
| Guest orders & reservations | Customer-scoped `/me/orders/`, `/me/reservations/` (create, list, cancel) |
| Favourites, profile phone & preferences | Fields on the user profile |
| Separate sign-in doors | Account type or `is_staff` on `GET /auth/me/` |
| Managers and staff opening their restaurant | Memberships on `GET /auth/me/` (today only owners can) |
| Add team member by email | Lookup by email (the API takes `user_id`; API mode asks for the account ID) |
| Guest name and phone on reservations | Reservation fields (API mode keeps them in the notes) |
| Restaurant-wide payment history | `GET /restaurants/:rid/payments/` |
| Profile editing | `PATCH /auth/me/` |
| Operating hours, restaurant settings | Fields on `Restaurant` |
| Low-stock alerts | Reorder threshold on `InventoryItem` (until then: below 25% of the largest delivery) |
| Platform console | `/admin/*` endpoints: overview, restaurants + review state, users + activation, memberships, audit, security events, per-service health |
| Email verification | Verification code endpoints |

In demo mode the demo data provides them. In API mode the screens say the feature is not available yet; nothing is simulated.
