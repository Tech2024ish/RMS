import { Button, Card, DetailList, Field, Input, PageHeader, Select, StatusBadge, Textarea, rules, schema, useForm, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { formatDate } from '../../../utils/format'

export default function RestaurantProfile() {
  const { db, actions } = useData()
  const { restaurant, can } = useWorkspace()
  const toast = useToast()
  const editable = can('owner')
  const tables = db.tables.filter((t) => t.restaurant_id === restaurant.id)
  const members = db.memberships.filter((m) => m.restaurant_id === restaurant.id)

  const form = useForm(
    {
      name: restaurant.name,
      description: restaurant.description,
      address: restaurant.address,
      phone: restaurant.phone,
      cuisine: restaurant.listing?.cuisine ?? '',
      neighborhood: restaurant.listing?.neighborhood ?? '',
      price_level: String(restaurant.listing?.price_level ?? 2),
      image: restaurant.listing?.image ?? '',
      tags: (restaurant.listing?.tags ?? []).join(', '),
    },
    schema({
      name: rules.required('Restaurant name'),
      phone: (v) => (v && !/^[+\d][\d\s()-]{6,}$/.test(v) ? 'Enter a valid phone number.' : ''),
      image: (v) => (v && !/^https?:\/\//.test(v) ? 'Use a web address starting with https://' : ''),
    }),
  )

  const save = form.handleSubmit(({ cuisine, neighborhood, price_level, image, tags, ...values }) =>
    attempt(
      () =>
        actions.updateRestaurant(restaurant.id, {
          ...values,
          listing: {
            cuisine,
            neighborhood,
            price_level: Number(price_level),
            image,
            tags: tags
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          },
        }),
      {
      toast,
      setErrors: form.setErrors,
      success: 'Restaurant profile saved',
      },
    ),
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
            <Field label="Cuisine" hint="Shown on your public listing.">
              <Input {...form.bind('cuisine')} disabled={!editable} />
            </Field>
            <Field label="Phone" error={form.errors.phone}>
              <Input type="tel" {...form.bind('phone')} disabled={!editable} />
            </Field>
            <Field label="Address">
              <Input {...form.bind('address')} disabled={!editable} />
            </Field>
            <Field label="Neighbourhood" hint="Helps guests find you nearby.">
              <Input {...form.bind('neighborhood')} disabled={!editable} />
            </Field>
            <Field label="Price level">
              <Select {...form.bind('price_level')} disabled={!editable}>
                <option value="1">$ · Budget</option>
                <option value="2">$$ · Moderate</option>
                <option value="3">$$$ · Upscale</option>
                <option value="4">$$$$ · Fine dining</option>
              </Select>
            </Field>
            <Field label="Tags" hint="Comma separated, e.g. Outdoor seating, Vegan options." error={form.errors.tags}>
              <Input {...form.bind('tags')} disabled={!editable} />
            </Field>
            <Field label="Cover photo URL" hint="A link to a landscape photo of your food or dining room." error={form.errors.image} className="span-2">
              <Input type="url" {...form.bind('image')} disabled={!editable} />
            </Field>
            <Field label="Description" hint="A sentence or two about your food and atmosphere." className="span-2">
              <Textarea rows={4} {...form.bind('description')} disabled={!editable} />
            </Field>
            {editable && (
              <div className="form-actions span-2">
                <Button variant="secondary" onClick={form.reset}>
                  Discard changes
                </Button>
                <Button type="submit">Save profile</Button>
              </div>
            )}
          </form>
        </Card>
        <div className="stack">
          <Card title="Status">
            <DetailList
              items={[
                ['Listing', <StatusBadge key="s" status={restaurant.review_state ?? 'approved'} />],
                ['Accepting guests', <StatusBadge key="a" status={restaurant.is_active ? 'active' : 'inactive'} />],
                ['Created', formatDate(restaurant.created_at)],
                ['Tables', tables.length],
                ['Team members', members.length],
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
