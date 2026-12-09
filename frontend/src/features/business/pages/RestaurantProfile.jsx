import { useEffect, useRef, useState } from 'react'
import { Button, Card, DetailList, Field, Icon, Input, PageHeader, Select, StatusBadge, Textarea, rules, schema, useForm, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { isUploadedCover } from '../../../data/api'
import { attempt, useData } from '../../../data/store'
import { formatDate } from '../../../utils/format'

const maxLength = (n) => (v) => (String(v ?? '').length > n ? `Use ${n} characters or fewer.` : '')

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
      // Limits of the restaurant record in the API (backend/domain/restaurants/models.py).
      name: [rules.required('Restaurant name'), maxLength(150)],
      phone: [(v) => (v && !/^[+\d][\d\s()-]{6,}$/.test(v) ? 'Enter a valid phone number.' : ''), maxLength(32)],
      address: maxLength(255),
      image: (v) => (v && /\s/.test(v.trim()) ? 'A web address cannot contain spaces.' : ''),
    }),
  )

  // Keep the photo field in step when an upload or removal changes it on the server.
  const savedImage = restaurant.listing?.image ?? ''
  useEffect(() => {
    form.set('image', savedImage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedImage])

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
            <Field label="Address" className="span-2" error={form.errors.address}>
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
            <CoverPhoto restaurant={restaurant} editable={editable} form={form} />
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

const ACCEPTED = 'image/jpeg,image/png,image/webp'
const MAX_BYTES = 5 * 1024 * 1024

/** Cover photo: upload a file (stored by the API), or paste a link to one hosted elsewhere. */
function CoverPhoto({ restaurant, editable, form }) {
  const { actions } = useData()
  const toast = useToast()
  const input = useRef(null)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [brokenSrc, setBrokenSrc] = useState(null)
  const image = form.values.image
  const uploaded = isUploadedCover(image)
  const broken = Boolean(image) && brokenSrc === image

  const choose = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!ACCEPTED.split(',').includes(file.type)) return setError('Choose a JPEG, PNG or WebP photo.')
    if (file.size > MAX_BYTES) return setError('Choose a photo smaller than 5 MB.')
    setError('')
    setBusy('upload')
    await attempt(() => actions.uploadCover(restaurant.id, file), {
      toast,
      setErrors: (fields) => setError(fields.image ?? fields.detail ?? 'The photo could not be uploaded.'),
      success: 'Cover photo uploaded',
    })
    setBusy(null)
  }

  const remove = async () => {
    setError('')
    setBusy('remove')
    await attempt(() => actions.removeCover(restaurant.id), { toast, success: 'Cover photo removed' })
    setBusy(null)
  }

  return (
    <Field
      label="Cover photo"
      hint="A landscape photo of your food or dining room. JPEG, PNG or WebP up to 5 MB; large photos are resized."
      error={error || form.errors.image}
      className="span-2"
    >
      <div className="stack" style={{ '--gap': '12px' }}>
        <div
          style={{
            aspectRatio: '16 / 7',
            maxHeight: 240,
            borderRadius: 'var(--radius-md, 12px)',
            overflow: 'hidden',
            border: '1px solid var(--color-line)',
            background: 'var(--color-surface-2, rgba(127,127,127,.08))',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          {image && !broken ? (
            <img src={image} alt={`${restaurant.name} cover`} onError={() => setBrokenSrc(image)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <span className="text-sm text-muted row" style={{ '--gap': '8px' }}>
              <Icon name="upload" size={18} /> {image ? 'This link does not open as an image.' : 'No cover photo yet'}
            </span>
          )}
        </div>
        {editable && (
          <>
            <input ref={input} type="file" accept={ACCEPTED} hidden onChange={choose} />
            <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' }}>
              <Button variant="secondary" icon="upload" loading={busy === 'upload'} disabled={Boolean(busy)} onClick={() => input.current?.click()}>
                {image ? 'Replace photo' : 'Upload photo'}
              </Button>
              {image && (
                <Button variant="ghost" icon="trash" loading={busy === 'remove'} disabled={Boolean(busy)} onClick={remove}>
                  Remove
                </Button>
              )}
            </div>
            {!uploaded && (
              <Input
                {...form.bind('image')}
                inputMode="url"
                placeholder="Or paste a link to a photo, e.g. www.example.com/cover.jpg"
                aria-label="Cover photo link"
              />
            )}
          </>
        )}
      </div>
    </Field>
  )
}
