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

The restaurant-team workspace (`/app`) uses the Django API (see [Connecting the API](#connecting-the-api)). To run it without a backend, set `VITE_DATA_MODE=demo` in `.env.local`. The guest app and platform console always run on demo data. In demo mode the sign-in pages have a **Use demo** button, or you can enter one of these accounts:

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

Screens read through `data/selectors.js` and write through the actions in `data/store.jsx`. Copy `.env.example` to `.env.local` to configure the connection.

- `data/api.js` is the only HTTP client: base URL from `VITE_API_BASE_URL`, JWT access token in memory, refresh token in session or local storage ("keep me signed in"), one shared refresh (refresh tokens rotate and are blacklisted), and DRF errors normalised into field messages.
- `data/remote.js` loads the selected restaurant into a cache with the demo database's shapes, according to the signed-in role (`GET /restaurants/workspaces/` gives each restaurant with the caller's role), and re-reads the affected data after every change.
- `data/store.jsx` uses the API actions for the business workspace and the demo actions for the guest and admin previews. With `VITE_DATA_MODE=demo` the business workspace uses the demo actions too.
- In development `npm run dev` (and `npm run preview`) proxy `/api` to `VITE_API_PROXY_TARGET`. Settings the API does not store yet (operating hours, service preferences, cuisine, profile names) are shown read-only when connected.
- `npm run test:integration` runs the data layer against a live backend; `npm run seed:demo` creates presentation data through the API.

### Endpoints the UI needs that the backend does not have yet

| Screen | Needed |
| --- | --- |
| Guest discovery, restaurant page | Public restaurant list/detail with cuisine, photo, rating, hours (`GET /public/restaurants/`) |
| Booking | Availability for date + party size (`GET /public/restaurants/:id/availability/`) |
| Guest orders & reservations | Customer-scoped `/me/orders/`, `/me/reservations/` (create, list, cancel) |
| Favourites, profile phone & preferences | Fields on the user profile |
| Separate sign-in doors | Account type or `is_staff` on `GET /auth/me/` |
| Operating hours, restaurant settings | Fields on `Restaurant` |
| Low-stock alerts | Reorder threshold on `InventoryItem` (until then: below 25% of the largest delivery) |
| Platform console | `/admin/*` endpoints: overview, restaurants + review state, users + activation, memberships, audit, security events, per-service health |
| Email verification | Verification code endpoints |
| Landing-page contact form | A public endpoint that stores contact messages for administrators (see below) |

Until those exist, the demo data provides them, and each screen notes where it depends on them.

### Contact form

The "Contact us" section at the bottom of the landing page (`features/marketing/ContactSection.jsx`, logic in `contact.js`) is the public site's single contact point: it handles questions and website feedback, and it is the only place that shows the support email. The FAQ button, the "or talk to us" link and the header's Contact link all scroll to it.

The info cards read `VITE_CONTACT_EMAIL`, `VITE_CONTACT_PHONE` and `VITE_CONTACT_LOCATION`; an empty phone or location hides that card. Support hours are a translated string (`landing.contact.cards.hoursValue`).

The form POSTs JSON to `VITE_CONTACT_URL`:

```json
{ "name": "…", "email": "…", "phone": "… or empty", "topic": "general | support | sales | suggestion | website_issue", "subject": "… or empty", "message": "…", "language": "en | fr | rw" }
```

Name, a valid email and a message (at most 2000 characters) are required. Any 2xx response counts as delivered; 4xx and 5xx responses and network failures are shown as errors, the message stays in the form, and a pre-filled email to the contact address is offered.

The backend has no such endpoint yet, so `VITE_CONTACT_URL` is empty by default. In that case messages are saved to the demo database in the visitor's browser, and the success note says so. Platform admins read them under **Admin → Messages** (`features/admin/pages/Messages.jsx`): the sidebar item and the notification bell show the unread count; admins can filter by folder and topic, search, open a message (which marks it read), reply by email, mark it unread, archive or delete it, and export CSV. Like the rest of the admin preview, this inbox runs on demo data, so it only shows messages sent from the same browser.

For real delivery, either set `VITE_CONTACT_URL` to a form-handling service that forwards submissions to the site owner, or add a backend route, for example `POST /api/v1/contact/`. That route should accept anonymous requests with throttling, validate the fields above, and store the entry; `GET/PATCH/DELETE /api/v1/admin/messages/` would then back the admin inbox, restricted to platform administrators. The URL is compiled into the public bundle, so it must not contain credentials.
