import { useMemo, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  Checkbox,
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
import { INVENTORY_UNITS, inventoryFor, itemSales, menuCategories, menuItems, ordersInRange } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { addDays, formatDate, formatMoney, formatNumber, toISODate, today } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { PhotoPicker } from '../components/PhotoPicker'
import { NO_PHOTO_CHANGE, savePhotoChange } from '../components/photoChange'
import { translate } from '../../../i18n/runtime'

// Field limits of the menu API (backend/domain/menu/models.py).
const maxLength = (n) => (v) => (String(v ?? '').length > n ? translate('validation.maxLength', { count: n }) : '')
const MAX_PRICE = 99999999.99

function CategoryModal({ open, onClose, category, rid }) {
  const { actions } = useData()
  const { t, k } = useT('business.menu')
  const toast = useToast()
  const form = useForm({ name: category?.name ?? '', description: category?.description ?? '' }, schema({ name: [rules.required(k('f.categoryName')), maxLength(100)] }))
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.saveCategory(rid, values, category?.id), {
      toast,
      setErrors: form.setErrors,
      success: category ? k('categoryUpdated') : k('categoryCreated'),
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={category ? k('editCategory') : k('newCategory')}
      description={k('categoryDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="category-form">
            {category ? t('ui.saveChanges') : k('createCategory')}
          </Button>
        </>
      }
    >
      <form id="category-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label={k('f.name')} required error={form.errors.name}>
          <Input {...form.bind('name')} placeholder={k('categoryPlaceholder')} data-autofocus />
        </Field>
        <Field label={k('f.description')} hint={k('categoryDescriptionHint')}>
          <Textarea rows={3} {...form.bind('description')} />
        </Field>
      </form>
    </Modal>
  )
}

/** The dish's stock links as [{ id, quantity }]; older responses only carry ids. */
const dishAmounts = (dish) => dish?.ingredient_amounts ?? (dish?.ingredients ?? []).map((id) => ({ id, quantity: '1' }))

/** "Beef 0.25 kg · Plantain 2 each" for the stock a dish uses per serving. */
function useStockSummary(rid) {
  const { db } = useData()
  const stock = new Map(inventoryFor(db, rid).map((i) => [i.id, i]))
  return (dish) =>
    dishAmounts(dish)
      .map(({ id, quantity }) => stock.get(id) && `${stock.get(id).name} ${formatNumber(Number(quantity), 3)} ${stock.get(id).unit}`)
      .filter(Boolean)
      .join(' · ')
}

/** Stock items a dish is made from, each with the amount one serving uses. */
function IngredientPicker({ rid, value, onChange, errors }) {
  const { db } = useData()
  const { k } = useT('business.menu')
  const linked = new Map(value.map((a) => [a.id, a.quantity]))
  const stock = inventoryFor(db, rid).filter((i) => i.is_active || linked.has(i.id))
  const toggle = (id, on) => onChange(on ? [...value, { id, quantity: '1' }] : value.filter((a) => a.id !== id))
  const setAmount = (id, quantity) => onChange(value.map((a) => (a.id === id ? { ...a, quantity } : a)))
  return (
    <Field label={k('f.ingredients')} hint={k('ingredientsHint')} error={errors}>
      {stock.length ? (
        <div className="ingredient-list">
          {[...stock]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((i) => (
              <div key={i.id} className="ingredient-row">
                <Checkbox
                  checked={linked.has(i.id)}
                  onChange={(e) => toggle(i.id, e.target.checked)}
                  label={i.name}
                  description={i.status === 'out' ? k('ingredientOut') : `${formatNumber(i.balance, 3)} ${i.unit}`}
                />
                {linked.has(i.id) && (
                  <label className="ingredient-row__amount">
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0.001"
                      step="0.001"
                      value={linked.get(i.id)}
                      onChange={(e) => setAmount(i.id, e.target.value)}
                      aria-label={k('amountFor', { name: i.name })}
                    />
                    <span className="text-xs text-muted">{k('perServing', { unit: i.unit })}</span>
                  </label>
                )}
              </div>
            ))}
        </div>
      ) : (
        <p className="text-sm text-muted">{k('noStock')}</p>
      )}
    </Field>
  )
}

/** Track a product sold as it is bought (a bottle, a can) as a stock item of the same name. */
function TrackStockModal({ dish, onClose }) {
  const { actions } = useData()
  const { t, k } = useT('business.menu')
  const toast = useToast()
  const form = useForm(
    { unit: 'each', quantity: '', reorder_level: '' },
    schema({
      quantity: (v) => (v !== '' && !(Number(v) >= 0) ? k('zeroOrMore') : ''),
      reorder_level: (v) => (v !== '' && !(Number(v) >= 0) ? k('zeroOrMore') : ''),
    }),
  )
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.trackItemInStock(dish.id, values), {
      toast,
      setErrors: form.setErrors,
      success: [k('trackedTitle', { name: dish.name }), k('trackedBody')],
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open
      onClose={onClose}
      title={k('trackTitle', { name: dish.name })}
      description={k('trackDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="track-form" icon="package">
            {k('track')}
          </Button>
        </>
      }
    >
      <form id="track-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label={k('f.unit')} error={form.errors.unit}>
          <Select {...form.bind('unit')} options={INVENTORY_UNITS} />
        </Field>
        <div className="form-grid form-grid--2">
          <Field label={k('f.openingStock')} hint={k('openingHint')} error={form.errors.quantity}>
            <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('quantity')} placeholder="0" data-autofocus />
          </Field>
          <Field label={k('f.reorder')} hint={k('reorderHint')} error={form.errors.reorder_level}>
            <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('reorder_level')} />
          </Field>
        </div>
        {form.errors.name && <p className="field__error">{form.errors.name}</p>}
      </form>
    </Modal>
  )
}

function DishEditor({ open, onClose, dish, categories, defaultCategory, rid }) {
  const { actions } = useData()
  const { t, k } = useT('business.menu')
  const toast = useToast()
  const form = useForm(
    {
      name: dish?.name ?? '',
      description: dish?.description ?? '',
      price: dish?.price ?? '',
      category: dish?.category ?? defaultCategory ?? categories[0]?.id ?? '',
      is_available: dish?.is_available ?? true,
      ingredient_amounts: dishAmounts(dish),
    },
    schema({
      name: [rules.required(k('f.dishName')), maxLength(150)],
      category: rules.required(k('f.category')),
      ingredient_amounts: (v) => (v.some((a) => !(Number(a.quantity) > 0)) ? k('amountPositive') : ''),
      price: [
        rules.required(k('f.price')),
        (v) => (Number(v) < 0 || Number.isNaN(Number(v)) ? k('priceMin') : Number(v) > MAX_PRICE ? k('priceMax') : ''),
      ],
    }),
  )
  // Photo changes are sent after the dish itself is saved (a new dish needs its id first).
  const [photo, setPhoto] = useState(NO_PHOTO_CHANGE)
  // Once saved, a retry (e.g. after a refused photo) updates the dish instead of adding it twice.
  const [savedId, setSavedId] = useState(dish?.id)
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(
      async () => {
        const item = await actions.saveItem(values, savedId)
        setSavedId(item.id)
        await savePhotoChange(
          photo,
          {
            upload: (file) => actions.uploadItemPhoto(item.id, file),
            link: (url) => actions.linkItemPhoto(item.id, url),
            remove: () => actions.removeItemPhoto(item.id),
          },
          Boolean(dish?.image),
        )
        return item
      },
      {
        toast,
        setErrors: form.setErrors,
        success: dish ? [k('dishUpdated'), values.name] : [k('dishAdded'), values.name],
      },
    )
    if (ok) onClose()
  })
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={dish ? k('editDish') : k('newDish')}
      description={dish ? k('lastUpdated', { date: formatDate(dish.updated_at) }) : k('newDishDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="dish-form">
            {dish ? t('ui.saveChanges') : k('addDish')}
          </Button>
        </>
      }
    >
      <form id="dish-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label={k('f.dishName')} required error={form.errors.name}>
          <Input {...form.bind('name')} placeholder={k('dishPlaceholder')} data-autofocus />
        </Field>
        <Field label={k('f.description')} hint={k('dishDescriptionHint')}>
          <Textarea rows={3} {...form.bind('description')} />
        </Field>
        <PhotoPicker
          label={k('f.photo')}
          hint={k('photoHint')}
          pending={k('photoPending')}
          icon="utensils"
          current={dish?.image}
          value={photo}
          onChange={(next) => {
            setPhoto(next)
            form.setErrors((e) => ({ ...e, image: undefined, url: undefined }))
          }}
          error={form.errors.image || form.errors.url}
        />
        <div className="form-grid form-grid--2">
          <Field label={k('f.price')} required error={form.errors.price}>
            <Input type="number" inputMode="decimal" min="0" step="0.01" {...form.bind('price')} placeholder="0.00" />
          </Field>
          <Field label={k('f.category')} required error={form.errors.category}>
            <Select {...form.bind('category')} options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </Field>
        </div>
        <IngredientPicker
          rid={rid}
          value={form.values.ingredient_amounts}
          onChange={(v) => form.set('ingredient_amounts', v)}
          errors={form.errors.ingredient_amounts || form.errors.ingredients}
        />
        <div className="card" style={{ padding: 16 }}>
          <div className="row row--between">
            <div>
              <p className="strong text-sm">{k('availableToOrder')}</p>
              <p className="text-xs text-subtle">{k('availableHint')}</p>
            </div>
            <Switch checked={form.values.is_available} onChange={(v) => form.set('is_available', v)} label={k('availableToOrder')} />
          </div>
        </div>
      </form>
    </Drawer>
  )
}

function DishDetails({ dish, category, sales, onClose, onEdit, rid }) {
  const { k } = useT('business.menu')
  const names = useStockSummary(rid)(dish)
  return (
    <Drawer
      open={Boolean(dish)}
      onClose={onClose}
      title={dish?.name}
      description={category?.name}
      footer={
        <Button icon="edit" onClick={onEdit}>
          {k('editDish')}
        </Button>
      }
    >
      {dish && (
        <div className="stack" style={{ '--gap': '20px' }}>
          {dish.image && <img className="dish-details__photo" src={dish.image} alt={dish.name} />}
          <p className="text-muted">{dish.description || k('noDescription')}</p>
          <DetailList
            items={[
              [k('f.price'), <span key="p" className="price">{formatMoney(dish.price)}</span>],
              [k('availability'), dish.is_available ? <Badge key="a" tone="success" dot>{k('available')}</Badge> : <Badge key="a" dot>{k('unavailable')}</Badge>],
              [k('f.ingredients'), names || k('noIngredients')],
              [k('sold30'), sales?.quantity_sold ?? 0],
              [k('revenue30'), formatMoney(sales?.gross_sales ?? 0)],
              [k('added'), formatDate(dish.created_at)],
            ]}
          />
        </div>
      )}
    </Drawer>
  )
}

export default function Menu() {
  const { db, version, actions } = useData()
  const { t, k } = useT('business.menu')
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
  const [stockFilter, setStockFilter] = useState('all')
  const [tracking, setTracking] = useState(null)
  const stockSummary = useStockSummary(rid)
  const tracked = (dish) => dishAmounts(dish).length > 0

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
      (stockFilter === 'all' || (stockFilter === 'tracked') === tracked(i)) &&
      `${i.name} ${i.description}`.toLowerCase().includes(query.toLowerCase()),
  )
  const unavailable = items.filter((i) => !i.is_available).length
  const untracked = items.filter((i) => !tracked(i)).length
  const avgPrice = items.length ? items.reduce((s, i) => s + Number(i.price), 0) / items.length : 0
  const currentCategory = categories.find((c) => c.id === activeCategory)

  const toggleAvailability = (dish) =>
    attempt(() => actions.saveItem({ ...dish, is_available: !dish.is_available }, dish.id), {
      toast,
      success: [dish.is_available ? k('markedUnavailable', { name: dish.name }) : k('availableAgain', { name: dish.name })],
    })

  const confirmDelete = () => {
    if (deleting.type === 'dish') attempt(() => actions.deleteItem(deleting.item.id), { toast, success: k('dishDeleted') })
    else {
      attempt(() => actions.deleteCategory(deleting.item.id), { toast, success: k('categoryDeleted') })
      setActiveCategory('all')
    }
    setDeleting(null)
  }

  return (
    <>
      <PageHeader
        title={t('business.nav.menu')}
        description={k('description')}
        actions={
          editable && (
            <>
              <Button variant="secondary" icon="tag" onClick={() => setCategoryModal({})}>
                {k('newCategory')}
              </Button>
              <Button icon="plus" onClick={() => setEditor({})} disabled={!categories.length}>
                {k('newDish')}
              </Button>
            </>
          )
        }
      />

      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('categories')} icon="tag" value={categories.length} hint={k('hiddenCount', { count: categories.filter((c) => !c.is_active).length })} />
        <StatCard label={k('dishes')} icon="utensils" value={items.length} hint={k('acrossCategories')} />
        <StatCard label={k('unavailable')} icon="ban" value={unavailable} hint={k('hiddenFromOrdering')} />
        <StatCard label={k('averagePrice')} icon="wallet" value={formatMoney(avgPrice)} hint={k('acrossDishes')} />
      </div>

      <div className="menu-layout">
        <Card title={k('categories')} className="hide-mobile-title">
          <nav className="category-list" aria-label={k('menuCategories')}>
            <button type="button" className="category-item" aria-pressed={activeCategory === 'all'} onClick={() => setActiveCategory('all')}>
              {k('allDishes')} <span className="category-item__count">{items.length}</span>
            </button>
            {categories.map((c) => (
              <button key={c.id} type="button" className="category-item" aria-pressed={activeCategory === c.id} onClick={() => setActiveCategory(c.id)}>
                {c.name}
                {!c.is_active && <Badge>{k('hidden')}</Badge>}
                <span className="category-item__count">{items.filter((i) => i.category === c.id).length}</span>
              </button>
            ))}
          </nav>
        </Card>

        <Card flush>
          <div className="toolbar">
            <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <SegmentedControl
              label={k('availability')}
              value={availability}
              onChange={setAvailability}
              options={[
                { value: 'all', label: t('ui.all') },
                { value: 'available', label: k('available') },
                { value: 'unavailable', label: k('unavailable') },
              ]}
            />
            {editable && (
              <SegmentedControl
                label={k('stockFilter')}
                value={stockFilter}
                onChange={setStockFilter}
                options={[
                  { value: 'all', label: k('stockAll') },
                  { value: 'tracked', label: k('stockTracked') },
                  { value: 'untracked', label: k('stockUntracked'), count: untracked },
                ]}
              />
            )}
            {currentCategory && editable && (
              <>
                <span className="spacer" />
                <div className="row" style={{ '--gap': '8px' }}>
                  <span className="text-sm text-muted hide-mobile">{k('showOnMenu')}</span>
                  <Switch
                    checked={currentCategory.is_active}
                    label={k('showCategory', { name: currentCategory.name })}
                    onChange={(is_active) => attempt(() => actions.saveCategory(rid, { ...currentCategory, is_active }, currentCategory.id), { toast, success: is_active ? k('categoryVisible') : k('categoryHidden') })}
                  />
                </div>
                <DropdownMenu
                  label={k('categoryActions')}
                  items={[
                    { label: k('renameCategory'), icon: 'edit', onClick: () => setCategoryModal(currentCategory) },
                    { label: k('deleteCategory'), icon: 'trash', danger: true, onClick: () => setDeleting({ type: 'category', item: currentCategory }) },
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
                          label={k('dishActions', { name: dish.name })}
                          items={[
                            { label: k('viewDetails'), icon: 'eye', onClick: () => setViewing(dish) },
                            { label: k('editDish'), icon: 'edit', onClick: () => setEditor({ dish }) },
                            ...(tracked(dish) ? [] : [{ label: k('trackInStock'), icon: 'package', onClick: () => setTracking(dish) }]),
                            { divider: true },
                            { label: k('deleteDish'), icon: 'trash', danger: true, onClick: () => setDeleting({ type: 'dish', item: dish }) },
                          ]}
                        />
                      )}
                    </div>
                    {dish.out_of_stock_ingredients?.length > 0 && (
                      <span title={k('outOfStockHint')}>
                        <Badge tone="danger">{k('outOfStockBadge', { names: dish.out_of_stock_ingredients.join(', ') })}</Badge>
                      </span>
                    )}
                    {dish.hidden_by_admin && (
                      <span title={k('hiddenByAdminHint')}>
                        <Badge tone="warning">{k('hiddenByAdmin')}</Badge>
                      </span>
                    )}
                    {editable &&
                      (tracked(dish) ? (
                        <p className="dish-card__stock text-xs">
                          <Icon name="package" size={12} /> {stockSummary(dish)}
                        </p>
                      ) : (
                        <span title={k('untrackedHint')}>
                          <Badge>{k('notTracked')}</Badge>
                        </span>
                      ))}
                    <p className="dish-card__desc">{dish.description}</p>
                    <p className="text-xs text-subtle">{categories.find((c) => c.id === dish.category)?.name} · {k('soldIn30', { count: sales.get(dish.id)?.quantity_sold ?? 0 })}</p>
                    <div className="dish-card__foot">
                      <span className="price">{formatMoney(dish.price)}</span>
                      <div className="row" style={{ '--gap': '8px' }}>
                        <span className="text-xs text-muted">{dish.is_available ? k('available') : k('unavailable')}</span>
                        <Switch checked={dish.is_available} label={k('dishAvailable', { name: dish.name })} onChange={() => toggleAvailability(dish)} disabled={!editable} />
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="utensils"
                title={items.length ? k('noMatch') : k('empty')}
                body={items.length ? k('noMatchBody') : k('emptyBody')}
                action={editable && categories.length > 0 && <Button icon="plus" onClick={() => setEditor({})}>{k('newDish')}</Button>}
              />
            )}
          </div>
        </Card>
      </div>

      {editor && (
        <DishEditor open onClose={() => setEditor(null)} dish={editor.dish} categories={categories} defaultCategory={currentCategory?.id} rid={rid} />
      )}
      {tracking && <TrackStockModal dish={tracking} onClose={() => setTracking(null)} />}
      {categoryModal && <CategoryModal open onClose={() => setCategoryModal(null)} category={categoryModal.id ? categoryModal : null} rid={rid} />}
      <DishDetails
        rid={rid}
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
        title={k('deleteTitle', { name: deleting?.item.name })}
        body={
          deleting?.type === 'category'
            ? k('deleteCategoryBody', { count: items.filter((i) => i.category === deleting?.item.id).length })
            : k('deleteDishBody')
        }
        confirmLabel={t('ui.delete')}
      />
    </>
  )
}
