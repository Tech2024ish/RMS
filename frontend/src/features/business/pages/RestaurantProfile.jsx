import { Button, Card, DetailList, Field, Input, PageHeader, StatusBadge, Textarea, rules, schema, useForm, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt } from '../../../data/store'
import { useGateway, useTables, useTeam } from '../../../data/gateway'
import { API_MODE } from '../../../api/config'
import { formatDate } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

// Limits of the restaurant record in the API (backend/domain/restaurants/models.py).
const maxLength = (n) => (v) => (String(v ?? '').length > n ? `Use ${n} characters or fewer.` : '')

export default function RestaurantProfile() {
  const gateway = useGateway()
  const { restaurant, can, refresh } = useWorkspace()
  const toast = useToast()
  const editable = can('owner')
  const tables = useTables(restaurant.id).data
  const members = useTeam(restaurant, { includeOwner: editable }).data

  const form = useForm(
    {
      name: restaurant.name,
      description: restaurant.description,
      address: restaurant.address,
      phone: restaurant.phone,
      cuisine: restaurant.listing?.cuisine ?? '',
    },
    schema({
      name: [rules.required('Restaurant name'), maxLength(150)],
      phone: [(v) => (v && !/^[+\d][\d\s()-]{6,}$/.test(v) ? 'Enter a valid phone number.' : ''), maxLength(32)],
      address: maxLength(255),
    }),
  )

  // The API stores name, description, address and phone; cuisine is demo-only for now.
  const [save, saving] = useSubmit(
    form.handleSubmit(async ({ cuisine, ...values }) => {
      const ok = await attempt(() => gateway.updateRestaurant(restaurant.id, { ...values, listing: { ...restaurant.listing, cuisine } }), {
        toast,
        setErrors: form.setErrors,
        success: 'Restaurant profile saved',
      })
      if (ok) refresh()
    }),
  )

  return (
    <>
      <PageHeader title="Restaurant profile" description="How your restaurant appears to guests and on receipts." />
      <div className="dash-grid">
        <Card title="Business information" subtitle={editable ? undefined : 'Only the owner can edit these details.'}>
          <form className="form-grid form-grid--2" onSubmit={save} noValidate>
            <Field label="Restaurant name" required error={form.errors.name} className="span-2">
              <Input {...form.bind('name')} disabled={!editable} />
            </Field>
            <Field label="Cuisine" hint={API_MODE ? 'Not stored by RMS yet.' : 'Shown on your public listing.'}>
              <Input {...form.bind('cuisine')} disabled={!editable || API_MODE} />
            </Field>
            <Field label="Phone" error={form.errors.phone}>
              <Input type="tel" {...form.bind('phone')} disabled={!editable} />
            </Field>
            <Field label="Address" className="span-2" error={form.errors.address}>
              <Input {...form.bind('address')} disabled={!editable} />
            </Field>
            <Field label="Description" hint="A sentence or two about your food and atmosphere." className="span-2">
              <Textarea rows={4} {...form.bind('description')} disabled={!editable} />
            </Field>
            {editable && (
              <div className="form-actions span-2">
                <Button variant="secondary" onClick={form.reset}>
                  Discard changes
                </Button>
                <Button type="submit" loading={saving}>
                  Save profile
                </Button>
              </div>
            )}
          </form>
        </Card>
        <div className="stack">
          <Card title="Status">
            <DetailList
              items={[
                // Listing review exists in the demo only; the API has no review state.
                ...(API_MODE ? [] : [['Listing', <StatusBadge key="s" status={restaurant.review_state ?? 'approved'} />]]),
                ['Accepting guests', <StatusBadge key="a" status={restaurant.is_active ? 'active' : 'inactive'} />],
                ['Created', formatDate(restaurant.created_at)],
                ['Tables', tables ? tables.length : '—'],
                ['Team members', members ? members.length : '—'],
              ]}
            />
          </Card>
          <Card title="Branches" subtitle="Each location is managed as its own restaurant.">
            <p className="text-sm text-muted">
              Add another location from the restaurant switcher in the sidebar. Every branch keeps its own menu, tables, team and reports, and you can move between them at any time.
            </p>
          </Card>
        </div>
      </div>
    </>
  )
}
