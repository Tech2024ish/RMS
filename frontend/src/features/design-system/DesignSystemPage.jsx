/*
 * Living brand book and component reference. Everything here renders the
 * real components and tokens, so it cannot drift from the product.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Logo, LogoMark } from '../../components/brand/Logo'
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  Icon,
  Input,
  Modal,
  Pagination,
  PasswordInput,
  ProgressBar,
  SearchInput,
  SegmentedControl,
  Select,
  Skeleton,
  StatCard,
  StatusBadge,
  Switch,
  Tabs,
  Textarea,
  useToast,
} from '../../components/ui'
import { DonutChart, TrendChart } from '../../components/charts/Charts'
import { useTheme } from '../../context/AppContexts'

const PALETTE = [
  ['Brand', [['Ink 900', '--ink-900', 'Structure, navigation, headings'], ['Ink 700', '--ink-700', 'Secondary structure'], ['Ember 600', '--ember-600', 'Primary actions (white text, 4.5:1)'], ['Ember 500', '--ember-500', 'Brand accent, icons, charts, display text'], ['Amber 500', '--amber-500', 'Premium accent, used sparingly']]],
  ['Surfaces', [['Canvas', '--color-canvas', 'App background (warm ivory)'], ['Surface', '--color-surface', 'Cards and panels'], ['Muted', '--color-surface-muted', 'Table headers, wells'], ['Line', '--color-line', 'Borders and dividers']]],
  ['Text', [['Primary', '--color-fg', 'Body and headings'], ['Secondary', '--color-fg-muted', 'Supporting text'], ['Subtle', '--color-fg-subtle', 'Hints and metadata']]],
  ['Status', [['Success', '--color-success', 'Completed, available, paid'], ['Warning', '--color-warning', 'Pending, low stock'], ['Danger', '--color-danger', 'Errors, cancelled, destructive'], ['Info', '--color-info', 'Confirmed, informational']]],
  ['Data', [['Chart 1', '--chart-1', ''], ['Chart 2', '--chart-2', ''], ['Chart 3', '--chart-3', ''], ['Chart 4', '--chart-4', ''], ['Chart 5', '--chart-5', '']]],
]

const ICONS = ['dashboard', 'store', 'calendar', 'receipt', 'book', 'table', 'package', 'card', 'users', 'shield', 'chart', 'trend', 'history', 'settings', 'bell', 'search', 'plus', 'edit', 'trash', 'download', 'filter', 'check', 'alert', 'info', 'heart', 'bag', 'star', 'clock', 'pin', 'utensils', 'wine', 'coffee', 'chef', 'flame', 'leaf', 'server']

function Section({ id, eyebrow, title, children, lead }) {
  return (
    <section id={id} style={{ padding: '56px 0', borderTop: '1px solid var(--color-line)' }}>
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="section__title" style={{ fontFamily: 'var(--font-display)', fontSize: 'var(--text-3xl)', marginTop: 8 }}>
        {title}
      </h2>
      {lead && <p className="text-muted" style={{ maxWidth: 720, marginTop: 8 }}>{lead}</p>}
      <div style={{ marginTop: 28 }}>{children}</div>
    </section>
  )
}

function Swatch({ name, token, use }) {
  return (
    <div className="card" style={{ overflow: 'hidden' }}>
      <div style={{ height: 72, background: `var(${token})`, borderBottom: '1px solid var(--color-line)' }} />
      <div style={{ padding: 12 }}>
        <p className="strong text-sm">{name}</p>
        <p className="mono text-subtle">{token}</p>
        {use && <p className="text-xs text-muted" style={{ marginTop: 4 }}>{use}</p>}
      </div>
    </div>
  )
}

export default function DesignSystemPage() {
  const toast = useToast()
  const { preference, setPreference } = useTheme()
  const [modal, setModal] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [tab, setTab] = useState('one')
  const [seg, setSeg] = useState('day')
  const [on, setOn] = useState(true)
  const [page, setPage] = useState(1)

  return (
    <div style={{ minHeight: '100vh' }}>
      <header className="site-header is-scrolled">
        <div className="container site-header__inner">
          <Link to="/">
            <Logo size={28} />
          </Link>
          <nav className="site-nav" aria-label="Sections">
            {['Direction', 'Logo', 'Color', 'Type', 'Icons', 'Components', 'Data', 'States'].map((s) => (
              <a key={s} href={`#${s.toLowerCase()}`}>{s}</a>
            ))}
          </nav>
          <div className="site-header__actions">
            <Link to="/" className="btn btn--ghost btn--sm hide-mobile">
              <Icon name="arrowLeft" size={16} /> Back to website
            </Link>
            <SegmentedControl label="Theme" value={preference === 'dark' ? 'dark' : 'light'} onChange={setPreference} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
          </div>
        </div>
      </header>
      <main id="main" className="container" style={{ paddingBottom: 96 }}>
        <div style={{ padding: '64px 0 40px' }}>
          <p className="eyebrow">RMS design system · v1.0</p>
          <h1 className="hero__title" style={{ fontFamily: 'var(--font-display)', fontSize: 'clamp(2.25rem, 5vw, 3.5rem)', marginTop: 12 }}>
            Ink & Ember
          </h1>
          <p className="text-muted" style={{ maxWidth: 680, marginTop: 12, fontSize: 'var(--text-lg)' }}>
            The brand, tokens and components behind every RMS screen: the public site, the restaurant dashboard, the guest app and the platform console.
          </p>
        </div>

        <Section id="direction" eyebrow="01 · Visual direction" title="Why Ink & Ember" lead="We compared four directions against the needs of a hospitality SaaS that is used for hours at a time and has to earn trust with money and data.">
          <div className="grid grid--2">
            {[
              ['Refined navy & neutrals', 'Highly credible and excellent for dense data, but it reads as generic enterprise or fintech and lacks hospitality warmth.', false],
              ['Warm editorial (terracotta, olive)', 'Inviting and food-forward, but terracotta sits too close to error red and amber, which weakens status colours in operations.', false],
              ['Charcoal & ivory', 'Premium and calm, but it has no ownable brand colour, and primary actions lose emphasis.', false],
              ['Ink & Ember (chosen)', 'Ink navy carries structure and trust. Ember orange (the warmth of a working kitchen) gives a confident hospitality signature and drives every primary action. Status amber is kept a distinct gold tone and always paired with a label. Warm off-white surfaces soften long shifts.', true],
            ].map(([t, b, chosen]) => (
              <Card key={t} style={chosen ? { borderColor: 'var(--color-primary)', borderWidth: 2 } : undefined}>
                <div className="row row--between">
                  <h3 className="card__title">{t}</h3>
                  {chosen && <Badge tone="brand">Recommended</Badge>}
                </div>
                <p className="text-sm text-muted" style={{ marginTop: 8 }}>{b}</p>
              </Card>
            ))}
          </div>
          <div className="grid grid--3" style={{ marginTop: 16 }}>
            {[
              ['Professional', 'Ink structure, restrained colour, precise data.'],
              ['Hospitable', 'Ember accent, bold display type, warm off-white canvas.'],
              ['In control', 'One status language everywhere: the same colour always means the same state.'],
            ].map(([t, b]) => (
              <div key={t}>
                <p className="strong">{t}</p>
                <p className="text-sm text-muted">{b}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section id="logo" eyebrow="02 · Logo" title="Manage Smart. Serve Better." lead="An italic RMS wordmark cut by a speed line, riding an ember swoosh, with data pixels breaking off the corner. Letters follow the foreground ink; swoosh and pixels are always ember. Keep clear space of half the wordmark’s height on every side.">
          <div className="grid grid--3">
            <Card><div style={{ display: 'grid', placeItems: 'center', minHeight: 140 }}><Logo size={40} tagline /></div></Card>
            <div className="card" style={{ background: 'var(--ink-900)', display: 'grid', placeItems: 'center', minHeight: 172 }}><Logo size={40} inverted tagline /></div>
            <Card><div className="row" style={{ justifyContent: 'center', minHeight: 140, '--gap': '24px' }}><LogoMark size={64} /><LogoMark size={40} /><LogoMark size={24} /><LogoMark size={16} /></div></Card>
          </div>
        </Section>

        <Section id="color" eyebrow="03 · Color" title="Palette & tokens" lead="All colours are CSS custom properties in src/styles/tokens.css and are remapped for dark mode. Status colours are for meaning only, never decoration. Text pairs meet WCAG 2.2 AA (4.5:1) on their surfaces.">
          <div className="stack" style={{ '--gap': '28px' }}>
            {PALETTE.map(([group, swatches]) => (
              <div key={group}>
                <p className="strong" style={{ marginBottom: 12 }}>{group}</p>
                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
                  {swatches.map(([name, token, use]) => (
                    <Swatch key={token} name={name} token={token} use={use} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section id="type" eyebrow="04 · Typography" title="Plus Jakarta Sans + Inter" lead="Plus Jakarta Sans, a confident geometric sans, is reserved for display moments: greetings, page heroes and marketing. Inter carries every interface and every number, with tabular figures for data.">
          <div className="stack" style={{ '--gap': '18px' }}>
            {[
              ['Display / 52', { fontFamily: 'var(--font-display)', fontSize: 52, lineHeight: 1.05, letterSpacing: '-0.03em' }, 'Run your restaurant.'],
              ['Heading / 30', { fontFamily: 'var(--font-display)', fontSize: 30 }, 'Good evening, Amara'],
              ['Title / 24 · Inter 600', { fontSize: 24, fontWeight: 600 }, 'Reservations'],
              ['Body / 16', { fontSize: 16 }, 'Confirm bookings, seat guests and keep the floor moving.'],
              ['Small / 14', { fontSize: 14, color: 'var(--color-fg-muted)' }, 'Last updated 4 minutes ago'],
              ['Data / 30 tabular', { fontSize: 30, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }, '$12,480.50'],
            ].map(([label, style, sample]) => (
              <div key={label} className="row row--wrap" style={{ alignItems: 'baseline', '--gap': '8px 24px', borderBottom: '1px solid var(--color-line)', paddingBottom: 12 }}>
                <span className="text-xs text-subtle mono" style={{ width: 170, flexShrink: 0 }}>{label}</span>
                <span style={style}>{sample}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section id="icons" eyebrow="05 · Iconography" title="Line icons, 24px grid" lead="1.75px stroke with round caps and joins, drawn in-house (components/ui/Icon.jsx). Icons support labels and never replace them in navigation.">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
            {ICONS.map((n) => (
              <div key={n} className="card" style={{ padding: 16, display: 'grid', placeItems: 'center', gap: 8 }}>
                <Icon name={n} size={22} />
                <span className="text-xs text-subtle mono">{n}</span>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted" style={{ marginTop: 20 }}>
            <strong>Photography:</strong> natural light, real dishes and rooms, warm tones, no stock smiles. <strong>Illustration:</strong> none in the product; empty states use icons with clear next steps.
          </p>
        </Section>

        <Section id="components" eyebrow="06 · Components" title="Buttons, inputs and controls">
          <div className="stack" style={{ '--gap': '28px' }}>
            <Card title="Buttons" subtitle="Primary, secondary, tertiary, ghost, destructive and ink; sizes sm, md and lg; loading and disabled states">
              <div className="stack">
                <div className="row row--wrap">
                  <Button>Primary</Button>
                  <Button variant="secondary">Secondary</Button>
                  <Button variant="tertiary">Tertiary</Button>
                  <Button variant="ghost">Ghost</Button>
                  <Button variant="destructive">Destructive</Button>
                  <Button variant="ink">Ink</Button>
                </div>
                <div className="row row--wrap">
                  <Button size="sm" icon="plus">Small</Button>
                  <Button icon="plus">Medium</Button>
                  <Button size="lg" trailingIcon="arrowRight">Large</Button>
                  <Button loading>Saving</Button>
                  <Button disabled>Disabled</Button>
                  <Button variant="secondary" iconOnly icon="edit" label="Edit" />
                </div>
              </div>
            </Card>
            <div className="grid grid--2">
              <Card title="Form fields">
                <div className="stack">
                  <Field label="Restaurant name" required hint="Shown to guests.">
                    <Input placeholder="Olea Kitchen & Bar" />
                  </Field>
                  <Field label="Email" error="Enter a valid email address.">
                    <Input defaultValue="amara@" />
                  </Field>
                  <Field label="Password">
                    <PasswordInput defaultValue="demo1234" />
                  </Field>
                  <Field label="Category">
                    <Select options={[{ value: 'm', label: 'Mains' }, { value: 's', label: 'Small plates' }]} />
                  </Field>
                  <Field label="Notes">
                    <Textarea rows={2} />
                  </Field>
                  <Field label="Disabled">
                    <Input disabled value="Not editable" />
                  </Field>
                </div>
              </Card>
              <Card title="Selection & navigation">
                <div className="stack">
                  <SearchInput label="Search orders" />
                  <Checkbox label="Accept online reservations" description="Guests can book from your listing." defaultChecked />
                  <div className="row">
                    <Switch checked={on} onChange={setOn} label="Available" /> <span className="text-sm">Available to order</span>
                  </div>
                  <SegmentedControl label="Grouping" value={seg} onChange={setSeg} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
                  <Tabs label="Example tabs" value={tab} onChange={setTab} tabs={[{ value: 'one', label: 'Active', count: 12 }, { value: 'two', label: 'Completed' }, { value: 'three', label: 'Cancelled' }]} />
                  <Pagination page={page} pages={5} total={48} pageSize={10} setPage={setPage} />
                </div>
              </Card>
            </div>
            <Card title="Status language" subtitle="One mapping, used for orders, tables, payments, stock and platform states">
              <div className="row row--wrap">
                {['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed', 'cancelled', 'available', 'occupied', 'reserved', 'paid', 'partially_paid', 'unpaid', 'low', 'out', 'pending_review', 'approved', 'suspended'].map((s) => (
                  <StatusBadge key={s} status={s} />
                ))}
              </div>
            </Card>
            <div className="grid grid--2">
              <Card title="Feedback">
                <div className="stack">
                  <Alert tone="info" title="Information">RMS records payments; it does not process them.</Alert>
                  <Alert tone="success" title="Saved">Menu changes are live.</Alert>
                  <Alert tone="warning" title="Low stock">3 items need a delivery.</Alert>
                  <Alert tone="danger" title="Could not save">Check the highlighted fields.</Alert>
                  <div className="row row--wrap">
                    <Button variant="secondary" onClick={() => toast.success('Order confirmed', 'The kitchen has the ticket.')}>Success toast</Button>
                    <Button variant="secondary" onClick={() => toast.error('Payment exceeds balance')}>Error toast</Button>
                    <Button variant="secondary" onClick={() => setModal(true)}>Modal</Button>
                    <Button variant="secondary" onClick={() => setConfirm(true)}>Confirm dialog</Button>
                  </div>
                </div>
              </Card>
              <Card title="Identity & progress">
                <div className="stack">
                  <div className="row row--wrap">
                    <Avatar name="Amara Okafor" />
                    <Avatar name="Daniel Mensah" size={32} />
                    <Avatar name="Kenji Tanaka" size={28} />
                    <Badge tone="brand">Owner</Badge>
                    <Badge tone="info">Manager</Badge>
                    <Badge>Staff</Badge>
                  </div>
                  <ProgressBar value={72} label="Occupancy" />
                  <ProgressBar value={18} tone="warning" label="Stock" />
                  <ProgressBar value={4} tone="danger" label="Stock" />
                </div>
              </Card>
            </div>
          </div>
        </Section>

        <Section id="data" eyebrow="07 · Data display" title="Stats, tables and charts" lead="Tables turn into stacked record cards below 768px. Charts use the five data tokens in order and always show values on hover.">
          <div className="stack">
            <div className="grid grid--4">
              <StatCard label="Revenue" icon="wallet" value="$48,210" delta={8.4} />
              <StatCard label="Orders" icon="receipt" value="1,284" delta={-2.1} />
              <StatCard label="Covers" icon="users" value="3,920" hint="Last 30 days" />
              <StatCard label="Avg. order" icon="card" value="$37.55" delta={4.0} />
            </div>
            <div className="dash-grid">
              <Card title="Trend chart">
                <TrendChart
                  data={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label, a: [820, 760, 910, 1040, 1620, 1880, 1310][i], b: [700, 690, 860, 990, 1400, 1700, 1250][i] }))}
                  series={[{ key: 'a', label: 'Gross sales', color: 'var(--chart-1)' }, { key: 'b', label: 'Collected', color: 'var(--chart-2)' }]}
                  formatValue={(v) => `$${v}`}
                />
              </Card>
              <Card title="Donut chart">
                <DonutChart data={[{ label: 'Card', value: 62, color: 'var(--chart-2)' }, { label: 'Cash', value: 21, color: 'var(--chart-3)' }, { label: 'Mobile money', value: 17, color: 'var(--chart-1)' }]} centerValue="100%" centerLabel="payments" formatValue={(v) => `${v}%`} />
              </Card>
            </div>
            <Card flush title="Data table">
              <DataTable
                rows={[
                  { id: 2143, table: 6, status: 'preparing', total: '$84.00' },
                  { id: 2144, table: 11, status: 'confirmed', total: '$126.50' },
                  { id: 2145, table: null, status: 'pending', total: '$21.00' },
                ]}
                columns={[
                  { key: 'id', header: 'Order', primary: true, render: (r) => <span className="strong">#{r.id}</span> },
                  { key: 'table', header: 'Table', render: (r) => (r.table ? `Table ${r.table}` : 'Counter') },
                  { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
                  { key: 'total', header: 'Total', align: 'right' },
                ]}
              />
            </Card>
          </div>
        </Section>

        <Section id="states" eyebrow="08 · States" title="Empty, loading and error">
          <div className="grid grid--3">
            <Card><EmptyState icon="calendar" title="No reservations today" body="Bookings you take appear here." action={<Button variant="secondary" icon="plus">New reservation</Button>} /></Card>
            <Card>
              <div className="stack">
                <Skeleton height={20} width="60%" />
                <Skeleton height={36} />
                <Skeleton height={36} />
                <Skeleton height={36} />
              </div>
            </Card>
            <Card><EmptyState icon="alert" title="We could not load orders" body="Check your connection and try again." action={<Button variant="secondary" icon="refresh">Retry</Button>} /></Card>
          </div>
        </Section>
      </main>
      <Modal open={modal} onClose={() => setModal(false)} title="Edit table 6" description="Modal with header, body and footer" footer={<><Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button><Button onClick={() => setModal(false)}>Save</Button></>}>
        <Field label="Seats"><Input type="number" defaultValue={4} /></Field>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => setConfirm(false)} title="Delete this dish?" body="Guests will no longer see it. Past orders keep the item name and price." confirmLabel="Delete" />
    </div>
  )
}
