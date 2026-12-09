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

Every area (restaurant team `/app`, guests `/eat`, platform console `/admin`) reads and writes through the Django API; nothing is stored as demo data in the browser. Start the backend first (`docker compose up` in the repository root, see [Connecting the API](#connecting-the-api)), then fill an empty database with sample restaurants and accounts:

```bash
docker compose exec web python backend/manage.py seed_demo_data --password <password>
```

That creates `owner@rms.demo`, `manager@rms.demo`, `staff@rms.demo` and `customer@rms.demo` with the password you choose (see the root README › Sample data).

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
- `data/remote.js` loads the selected restaurant into a cache, according to the signed-in role (`GET /restaurants/workspaces/` gives each restaurant with the caller's role), and re-reads the affected data after every change.
- `data/store.jsx` combines the API actions of the business workspace (`remote.js`), the guest area (`customer.js`) and the platform console (`admin.js`).
- In development `npm run dev` (and `npm run preview`) proxy `/api` to `VITE_API_PROXY_TARGET`.
- `npm run test:integration` runs the data layer against a live backend. It creates `Integration Bistro …` restaurants and `it-…@example.com` accounts, so point it at a test database, not one you use.

### Contact form

The "Contact us" section at the bottom of the landing page (`features/marketing/ContactSection.jsx`, logic in `contact.js`) is the public site's single contact point: it handles questions and website feedback, and it is the only place that shows the support email. The FAQ button, the "or talk to us" link and the header's Contact link all scroll to it.

The info cards read `VITE_CONTACT_EMAIL`, `VITE_CONTACT_PHONE` and `VITE_CONTACT_LOCATION`; an empty phone or location hides that card. Support hours are a translated string (`landing.contact.cards.hoursValue`).

The form POSTs JSON to the API's `POST /api/v1/platform/contact/` (anonymous, at most 5 messages an hour per address), or to `VITE_CONTACT_URL` when that is set, for example to use a form-handling service instead:

```json
{ "name": "…", "email": "…", "phone": "… or empty", "topic": "general | support | sales | suggestion | website_issue", "subject": "… or empty", "message": "…", "language": "en | fr | rw" }
```

Name, a valid email and a message (at most 2000 characters) are required. Any 2xx response counts as delivered; 4xx and 5xx responses and network failures are shown as errors, the message stays in the form, and a pre-filled email to the contact address is offered.

Platform admins read messages under **Admin → Messages** (`features/admin/pages/Messages.jsx`, served by `GET/PATCH/DELETE /api/v1/admin/messages/`): the sidebar item and the notification bell show the unread count; admins can filter by folder and topic, search, open a message (which marks it read), reply by email, mark it unread, archive or delete it, and export CSV. The URL is compiled into the public bundle, so it must not contain credentials.
