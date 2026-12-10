import { useEffect, useRef, useState } from 'react'
import { Button, Card, DetailList, Field, Icon, Input, PageHeader, Select, StatusBadge, Textarea, rules, schema, useForm, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { isUploadedCover } from '../../../data/api'
import { attempt, useData } from '../../../data/store'
import { formatDate } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { translate } from '../../../i18n/runtime'

const maxLength = (n) => (v) => (String(v ?? '').length > n ? translate('validation.maxLength', { count: n }) : '')

export default function RestaurantProfile() {
  const { db, actions } = useData()
  const { t, k } = useT('business.profile')
  const { restaurant, can } = useWorkspace()
  const toast = useToast()
  const editable = can('owner')
  const tables = db.tables.filter((x) => x.restaurant_id === restaurant.id)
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
      name: [rules.required(k('f.name')), maxLength(150)],
      phone: [(v) => (v && !/^[+\d][\d\s()-]{6,}$/.test(v) ? t('validation.phoneInvalid') : ''), maxLength(32)],
      address: maxLength(255),
      image: (v) => (v && /\s/.test(v.trim()) ? k('noSpaces') : ''),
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
              .map((tag) => tag.trim())
              .filter(Boolean),
          },
        }),
      {
      toast,
      setErrors: form.setErrors,
      success: k('saved'),
      },
    ),
  )

  return (
    <>
      <PageHeader title={k('title')} description={k('description')} />
      <div className="dash-grid">
        <Card title={k('business')} subtitle={editable ? undefined : k('ownerOnly')}>
          <form className="form-grid form-grid--2" onSubmit={save} noValidate>
            <Field label={k('f.name')} required error={form.errors.name} className="span-2">
              <Input {...form.bind('name')} disabled={!editable} />
            </Field>
            <Field label={k('f.cuisine')} hint={k('cuisineHint')}>
              <Input {...form.bind('cuisine')} disabled={!editable} />
            </Field>
            <Field label={t('auth.fields.phone')} error={form.errors.phone}>
              <Input type="tel" {...form.bind('phone')} disabled={!editable} />
            </Field>
            <Field label={k('f.address')} className="span-2" error={form.errors.address}>
              <Input {...form.bind('address')} disabled={!editable} />
            </Field>
            <Field label={k('f.neighborhood')} hint={k('neighborhoodHint')}>
              <Input {...form.bind('neighborhood')} disabled={!editable} />
            </Field>
            <Field label={k('f.price')}>
              <Select {...form.bind('price_level')} disabled={!editable}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={String(n)}>
                    {'$'.repeat(n)} · {k(`price.${n}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={k('f.tags')} hint={k('tagsHint')} error={form.errors.tags}>
              <Input {...form.bind('tags')} disabled={!editable} />
            </Field>
            <CoverPhoto restaurant={restaurant} editable={editable} form={form} />
            <Field label={t('business.menu.f.description')} hint={k('descriptionHint')} className="span-2">
              <Textarea rows={4} {...form.bind('description')} disabled={!editable} />
            </Field>
            {editable && (
              <div className="form-actions span-2">
                <Button variant="secondary" onClick={form.reset}>
                  {k('discard')}
                </Button>
                <Button type="submit">{k('save')}</Button>
              </div>
            )}
          </form>
        </Card>
        <div className="stack">
          <Card title={t('business.tables.f.status')}>
            <DetailList
              items={[
                [k('listing'), <StatusBadge key="s" status={restaurant.review_state ?? 'approved'} />],
                [k('accepting'), <StatusBadge key="a" status={restaurant.is_active ? 'active' : 'inactive'} />],
                [t('business.inventoryItem.created'), formatDate(restaurant.created_at)],
                [t('business.nav.tables'), tables.length],
                [t('business.team.members'), members.length],
              ]}
            />
          </Card>
          <Card title={k('branches')} subtitle={k('branchesSubtitle')}>
            <p className="text-sm text-muted">{k('branchesBody')}</p>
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
  const { t, k } = useT('business.profile')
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
    if (!ACCEPTED.split(',').includes(file.type)) return setError(t('business.menu.photoType'))
    if (file.size > MAX_BYTES) return setError(t('business.menu.photoSize'))
    setError('')
    setBusy('upload')
    await attempt(() => actions.uploadCover(restaurant.id, file), {
      toast,
      setErrors: (fields) => setError(fields.image ?? fields.detail ?? k('uploadFailed')),
      success: k('coverUploaded'),
    })
    setBusy(null)
  }

  const remove = async () => {
    setError('')
    setBusy('remove')
    await attempt(() => actions.removeCover(restaurant.id), { toast, success: k('coverRemoved') })
    setBusy(null)
  }

  return (
    <Field
      label={k('cover')}
      hint={k('coverHint')}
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
            <img src={image} alt={k('coverAlt', { name: restaurant.name })} onError={() => setBrokenSrc(image)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <span className="text-sm text-muted row" style={{ '--gap': '8px' }}>
              <Icon name="upload" size={18} /> {image ? k('brokenLink') : k('noCover')}
            </span>
          )}
        </div>
        {editable && (
          <>
            <input ref={input} type="file" accept={ACCEPTED} hidden onChange={choose} />
            <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' }}>
              <Button variant="secondary" icon="upload" loading={busy === 'upload'} disabled={Boolean(busy)} onClick={() => input.current?.click()}>
                {image ? t('business.menu.replacePhoto') : k('uploadPhoto')}
              </Button>
              {image && (
                <Button variant="ghost" icon="trash" loading={busy === 'remove'} disabled={Boolean(busy)} onClick={remove}>
                  {t('ui.remove')}
                </Button>
              )}
            </div>
            {!uploaded && (
              <Input
                {...form.bind('image')}
                inputMode="url"
                placeholder={k('linkPlaceholder')}
                aria-label={k('linkLabel')}
              />
            )}
          </>
        )}
      </div>
    </Field>
  )
}
