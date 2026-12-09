import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DetailList,
  Drawer,
  DropdownMenu,
  EmptyState,
  Field,
  Icon,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedControl,
  Select,
  StatCard,
  Switch,
  Textarea,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { itemSales, menuCategories, menuItems, ordersInRange } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { addDays, formatDate, formatMoney, toISODate, today } from '../../../utils/format'

// Field limits of the menu API (backend/domain/menu/models.py).
const maxLength = (n) => (v) => (String(v ?? '').length > n ? `Use ${n} characters or fewer.` : '')
const MAX_PRICE = 99999999.99

function CategoryModal({ open, onClose, category, rid }) {
  const { actions } = useData()
  const toast = useToast()
  const form = useForm({ name: category?.name ?? '', description: category?.description ?? '' }, schema({ name: [rules.required('Category name'), maxLength(100)] }))
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.saveCategory(rid, values, category?.id), {
      toast,
      setErrors: form.setErrors,
      success: category ? 'Category updated' : 'Category created',
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={category ? 'Edit category' : 'New category'}
      description="Categories group dishes on your menu, in the order you set."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="category-form">
            {category ? 'Save changes' : 'Create category'}
          </Button>
        </>
      }
    >
      <form id="category-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Name" required error={form.errors.name}>
          <Input {...form.bind('name')} placeholder="e.g. Small plates" data-autofocus />
        </Field>
        <Field label="Description" hint="Optional. Shown under the category heading.">
          <Textarea rows={3} {...form.bind('description')} />
        </Field>
      </form>
    </Modal>
  )
}

function DishEditor({ open, onClose, dish, categories, defaultCategory }) {
  const { actions } = useData()
  const toast = useToast()
  const form = useForm(
    {
      name: dish?.name ?? '',
      description: dish?.description ?? '',
      price: dish?.price ?? '',
      category: dish?.category ?? defaultCategory ?? categories[0]?.id ?? '',
      is_available: dish?.is_available ?? true,
    },
    schema({
      name: [rules.required('Dish name'), maxLength(150)],
      category: rules.required('Category'),
      price: [
        rules.required('Price'),
        (v) => (Number(v) < 0 || Number.isNaN(Number(v)) ? 'Enter a price of 0 or more.' : Number(v) > MAX_PRICE ? 'Enter a smaller price.' : ''),
      ],
    }),
  )
  // Photo changes are sent after the dish itself is saved (a new dish needs its id first).
  const [photo, setPhoto] = useState({ file: null, remove: false })
  // Once saved, a retry (e.g. after a refused photo) updates the dish instead of adding it twice.
  const [savedId, setSavedId] = useState(dish?.id)
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(
      async () => {
        const item = await actions.saveItem(values, savedId)
        setSavedId(item.id)
        if (photo.file) await actions.uploadItemPhoto(item.id, photo.file)
        else if (photo.remove && dish?.image) await actions.removeItemPhoto(item.id)
        return item
      },
      {
        toast,
        setErrors: form.setErrors,
        success: dish ? ['Dish updated', values.name] : ['Dish added to the menu', values.name],
      },
    )
    if (ok) onClose()
  })
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={dish ? 'Edit dish' : 'New dish'}
      description={dish ? `Last updated ${formatDate(dish.updated_at)}` : 'Add a dish guests can order.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="dish-form">
            {dish ? 'Save changes' : 'Add dish'}
          </Button>
        </>
      }
    >
      <form id="dish-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Dish name" required error={form.errors.name}>
          <Input {...form.bind('name')} placeholder="e.g. Charred octopus" data-autofocus />
        </Field>
        <Field label="Description" hint="Ingredients and preparation. Guests read this when ordering.">
          <Textarea rows={3} {...form.bind('description')} />
        </Field>
        <DishPhotoPicker
          current={dish?.image}
          value={photo}
          onChange={(next) => {
            setPhoto(next)
            form.setErrors((e) => ({ ...e, image: undefined }))
          }}
          error={form.errors.image}
        />
        <div className="form-grid form-grid--2">
          <Field label="Price" required error={form.errors.price}>
            <Input type="number" inputMode="decimal" min="0" step="0.01" {...form.bind('price')} placeholder="0.00" />
          </Field>
          <Field label="Category" required error={form.errors.category}>
            <Select {...form.bind('category')} options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
        </div>
        <div className="card" style={{ padding: 16 }}>
          <div className="row row--between">
            <div>
              <p className="strong text-sm">Available to order</p>
              <p className="text-xs text-subtle">Turn off when an ingredient runs out. The dish stays on your menu.</p>
            </div>
            <Switch checked={form.values.is_available} onChange={(v) => form.set('is_available', v)} label="Available to order" />
          </div>
        </div>
      </form>
    </Drawer>
  )
}

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PHOTO_MAX_BYTES = 5 * 1024 * 1024

/** Choose, replace or remove a dish photo. The change is applied when the dish is saved. */
function DishPhotoPicker({ current, value, onChange, error }) {
  const input = useRef(null)
  const [preview, setPreview] = useState(null)
  const [problem, setProblem] = useState('')
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  const choose = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!PHOTO_TYPES.includes(file.type)) return setProblem('Choose a JPEG, PNG or WebP photo.')
    if (file.size > PHOTO_MAX_BYTES) return setProblem('Choose a photo smaller than 5 MB.')
    setProblem('')
    setPreview(URL.createObjectURL(file))
    onChange({ file, remove: false })
  }
  const clear = () => {
    setProblem('')
    setPreview(null)
    onChange({ file: null, remove: true })
  }

  const shown = preview ?? (value.remove ? null : current)
  return (
    <Field label="Photo" hint="Optional. A square or landscape photo of the dish, JPEG, PNG or WebP up to 5 MB." error={problem || error}>
      <div className="dish-photo-picker">
        <div className="dish-photo-picker__preview">
          {shown ? <img src={shown} alt="" /> : <Icon name="utensils" size={24} />}
        </div>
        <input ref={input} type="file" accept={PHOTO_TYPES.join(',')} hidden onChange={choose} />
        <div className="stack" style={{ '--gap': '8px' }}>
          <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" icon="upload" onClick={() => input.current?.click()}>
              {shown ? 'Replace photo' : 'Add photo'}
            </Button>
            {shown && (
              <Button variant="ghost" size="sm" icon="trash" onClick={clear}>
                Remove
              </Button>
            )}
          </div>
          {(value.file || (value.remove && current)) && <p className="text-xs text-subtle">Saved when you save the dish.</p>}
        </div>
      </div>
    </Field>
  )
}

function DishDetails({ dish, category, sales, onClose, onEdit }) {
  return (
    <Drawer
      open={Boolean(dish)}
      onClose={onClose}
      title={dish?.name}
      description={category?.name}
      footer={
        <Button icon="edit" onClick={onEdit}>
          Edit dish
        </Button>
      }
    >
      {dish && (
        <div className="stack" style={{ '--gap': '20px' }}>
          {dish.image && <img className="dish-details__photo" src={dish.image} alt={dish.name} />}
          <p className="text-muted">{dish.description || 'No description yet.'}</p>
          <DetailList
            items={[
              ['Price', <span key="p" className="price">{formatMoney(dish.price)}</span>],
              ['Availability', dish.is_available ? <Badge key="a" tone="success" dot>Available</Badge> : <Badge key="a" dot>Unavailable</Badge>],
              ['Sold · last 30 days', sales?.quantity_sold ?? 0],
              ['Revenue · last 30 days', formatMoney(sales?.gross_sales ?? 0)],
              ['Added', formatDate(dish.created_at)],
            ]}
          />
        </div>
      )}
    </Drawer>
  )
}

export default function Menu() {
  const { db, version, actions } = useData()
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const editable = allowed('manageMenu')
  const [activeCategory, setActiveCategory] = useState('all')
  const [query, setQuery] = useState('')
  const [availability, setAvailability] = useState('all')
  const [editor, setEditor] = useState(null)
  const [categoryModal, setCategoryModal] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const { categories, items, sales } = useMemo(() => {
    const orders = ordersInRange(db, rid, toISODate(addDays(new Date(), -29)), today())
    return {
      categories: menuCategories(db, rid),
      items: menuItems(db, rid),
      sales: new Map(itemSales(orders).map((s) => [s.menu_item_id, s])),
    }
  }, [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = items.filter(
    (i) =>
      (activeCategory === 'all' || i.category === activeCategory) &&
      (availability === 'all' || (availability === 'available') === i.is_available) &&
      `${i.name} ${i.description}`.toLowerCase().includes(query.toLowerCase()),
  )
  const unavailable = items.filter((i) => !i.is_available).length
  const avgPrice = items.length ? items.reduce((s, i) => s + Number(i.price), 0) / items.length : 0
  const currentCategory = categories.find((c) => c.id === activeCategory)

  const toggleAvailability = (dish) =>
    attempt(() => actions.saveItem({ ...dish, is_available: !dish.is_available }, dish.id), {
      toast,
      success: [`${dish.name} ${dish.is_available ? 'marked unavailable' : 'is available again'}`],
    })

  const confirmDelete = () => {
    if (deleting.type === 'dish') attempt(() => actions.deleteItem(deleting.item.id), { toast, success: 'Dish deleted' })
    else {
      attempt(() => actions.deleteCategory(deleting.item.id), { toast, success: 'Category deleted' })
      setActiveCategory('all')
    }
    setDeleting(null)
  }

  return (
    <>
      <PageHeader
        title="Menu"
        description="Categories and dishes guests can order. Changes appear on your public menu immediately."
        actions={
          editable && (
            <>
              <Button variant="secondary" icon="tag" onClick={() => setCategoryModal({})}>
                New category
              </Button>
              <Button icon="plus" onClick={() => setEditor({})} disabled={!categories.length}>
                New dish
              </Button>
            </>
          )
        }
      />

      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Categories" icon="tag" value={categories.length} hint={`${categories.filter((c) => !c.is_active).length} hidden`} />
        <StatCard label="Dishes" icon="utensils" value={items.length} hint="Across all categories" />
        <StatCard label="Unavailable" icon="ban" value={unavailable} hint="Hidden from ordering" />
        <StatCard label="Average price" icon="wallet" value={formatMoney(avgPrice)} hint="Across all dishes" />
      </div>

      <div className="menu-layout">
        <Card title="Categories" className="hide-mobile-title">
          <nav className="category-list" aria-label="Menu categories">
            <button type="button" className="category-item" aria-pressed={activeCategory === 'all'} onClick={() => setActiveCategory('all')}>
              All dishes <span className="category-item__count">{items.length}</span>
            </button>
            {categories.map((c) => (
              <button key={c.id} type="button" className="category-item" aria-pressed={activeCategory === c.id} onClick={() => setActiveCategory(c.id)}>
                {c.name}
                {!c.is_active && <Badge>Hidden</Badge>}
                <span className="category-item__count">{items.filter((i) => i.category === c.id).length}</span>
              </button>
            ))}
          </nav>
        </Card>

        <Card flush>
          <div className="toolbar">
            <SearchInput label="Search dishes" value={query} onChange={(e) => setQuery(e.target.value)} />
            <SegmentedControl
              label="Availability"
              value={availability}
              onChange={setAvailability}
              options={[
                { value: 'all', label: 'All' },
                { value: 'available', label: 'Available' },
                { value: 'unavailable', label: 'Unavailable' },
              ]}
            />
            {currentCategory && editable && (
              <>
                <span className="spacer" />
                <div className="row" style={{ '--gap': '8px' }}>
                  <span className="text-sm text-muted hide-mobile">Show on menu</span>
                  <Switch
                    checked={currentCategory.is_active}
                    label={`Show ${currentCategory.name} on menu`}
                    onChange={(is_active) => attempt(() => actions.saveCategory(rid, { ...currentCategory, is_active }, currentCategory.id), { toast, success: is_active ? 'Category visible to guests' : 'Category hidden from guests' })}
                  />
                </div>
                <DropdownMenu
                  label="Category actions"
                  items={[
                    { label: 'Rename category', icon: 'edit', onClick: () => setCategoryModal(currentCategory) },
                    { label: 'Delete category', icon: 'trash', danger: true, onClick: () => setDeleting({ type: 'category', item: currentCategory }) },
                  ]}
                />
              </>
            )}
          </div>
          <div style={{ padding: 16 }}>
            {visible.length ? (
              <div className="dish-grid">
                {visible.map((dish) => (
                  <article key={dish.id} className={cx('card card--interactive dish-card', !dish.is_available && 'is-unavailable')}>
                    {dish.image && (
                      <button type="button" className="dish-card__photo" onClick={() => setViewing(dish)} tabIndex={-1} aria-hidden>
                        <img src={dish.image} alt="" loading="lazy" />
                      </button>
                    )}
                    <div className="row row--between" style={{ alignItems: 'flex-start' }}>
                      <button type="button" className="dish-card__name" style={{ textAlign: 'left' }} onClick={() => setViewing(dish)}>
                        {dish.name}
                      </button>
                      {editable && (
                        <DropdownMenu
                          label={`Actions for ${dish.name}`}
                          items={[
                            { label: 'View details', icon: 'eye', onClick: () => setViewing(dish) },
                            { label: 'Edit dish', icon: 'edit', onClick: () => setEditor({ dish }) },
                            { divider: true },
                            { label: 'Delete dish', icon: 'trash', danger: true, onClick: () => setDeleting({ type: 'dish', item: dish }) },
                          ]}
                        />
                      )}
                    </div>
                    <p className="dish-card__desc">{dish.description}</p>
                    <p className="text-xs text-subtle">{categories.find((c) => c.id === dish.category)?.name} · {sales.get(dish.id)?.quantity_sold ?? 0} sold in 30 days</p>
                    <div className="dish-card__foot">
                      <span className="price">{formatMoney(dish.price)}</span>
                      <div className="row" style={{ '--gap': '8px' }}>
                        <span className="text-xs text-muted">{dish.is_available ? 'Available' : 'Unavailable'}</span>
                        <Switch checked={dish.is_available} label={`${dish.name} available`} onChange={() => toggleAvailability(dish)} disabled={!editable} />
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="utensils"
                title={items.length ? 'No dishes match your filters' : 'Your menu is empty'}
                body={items.length ? 'Try a different search or category.' : 'Start with a category, then add your first dish.'}
                action={editable && categories.length > 0 && <Button icon="plus" onClick={() => setEditor({})}>New dish</Button>}
              />
            )}
          </div>
        </Card>
      </div>

      {editor && (
        <DishEditor open onClose={() => setEditor(null)} dish={editor.dish} categories={categories} defaultCategory={currentCategory?.id} />
      )}
      {categoryModal && <CategoryModal open onClose={() => setCategoryModal(null)} category={categoryModal.id ? categoryModal : null} rid={rid} />}
      <DishDetails
        dish={viewing}
        category={categories.find((c) => c.id === viewing?.category)}
        sales={viewing && sales.get(viewing.id)}
        onClose={() => setViewing(null)}
        onEdit={() => {
          setEditor({ dish: viewing })
          setViewing(null)
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        title={deleting?.type === 'category' ? `Delete “${deleting?.item.name}”?` : `Delete “${deleting?.item.name}”?`}
        body={
          deleting?.type === 'category'
            ? `This also deletes the ${items.filter((i) => i.category === deleting?.item.id).length} dishes in this category. Past orders keep their item names and prices.`
            : 'Guests will no longer see this dish. Past orders keep the item name and price. To pause it temporarily, mark it unavailable instead.'
        }
        confirmLabel="Delete"
      />
    </>
  )
}
