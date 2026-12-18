import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, EmptyState, Field, Icon, PageHeader, Textarea, useToast } from '../../../components/ui'
import { cx } from '../../../utils/cx'
import { formatMoney, useCurrency } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'
import { translate } from '../../../i18n/runtime'
import { CART_NOTE_LIMIT } from '../lib/cart'
import { useCheckedCart } from '../useCheckedCart'

const MAX_QTY = 20

export function QtyControl({ value, onChange, label, max = MAX_QTY }) {
  return (
    <div className="qty" role="group" aria-label={translate('customer.cart.quantityOf', { name: label })}>
      <button type="button" onClick={() => onChange(value - 1)} aria-label={translate(value === 1 ? 'customer.cart.removeLine' : 'customer.cart.decreaseLine', { name: label })}>
        <Icon name={value === 1 ? 'trash' : 'minus'} size={14} />
      </button>
      <span aria-live="polite">{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={translate('customer.cart.increaseLine', { name: label })}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
}

/** Totals from the live menu prices. No taxes or fees are added: the order total is the dishes' total. */
export function OrderSummary({ check, children }) {
  const { k } = useT('customer.cart')
  return (
    <Card title={k('summary')}>
      <div className="totals" style={{ paddingTop: 0 }}>
        <div>
          <span className="text-muted">{k('itemsCount', { count: check.count })}</span>
          <span className="tabular">{formatMoney(check.subtotal)}</span>
        </div>
        <hr className="divider" />
        <div className="totals__grand">
          <span>{k('total')}</span>
          <span className="tabular">{formatMoney(check.subtotal)}</span>
        </div>
      </div>
      <p className="text-xs text-subtle" style={{ marginTop: 8 }}>{k('priceNote')}</p>
      {children && <div style={{ marginTop: 20 }}>{children}</div>}
    </Card>
  )
}

/** Why an order cannot go ahead yet, as one alert; null when it can. */
export function CartProblems({ checked }) {
  const { k } = useT('customer.cart')
  const { cart, check, closed, menuFailed, retry } = checked
  if (closed) return <Alert tone="warning" title={k('closedTitle')}>{k('closedBody')}</Alert>
  if (menuFailed) {
    return (
      <Alert tone="warning" title={k('uncheckedTitle')}>
        <p>{k('uncheckedBody')}</p>
        <Button size="sm" variant="secondary" icon="refresh" onClick={retry} style={{ marginTop: 8 }}>
          {k('retry')}
        </Button>
      </Alert>
    )
  }
  if (!check.problems.length) return null
  return (
    <Alert tone="warning" title={k('problemsTitle', { count: check.problems.length })}>
      <p>{k('problemsBody')}</p>
      <Button size="sm" variant="secondary" onClick={() => check.problems.forEach((l) => cart.setQuantity(l.id, 0))} style={{ marginTop: 8 }}>
        {k('removeUnavailable')}
      </Button>
    </Alert>
  )
}

export default function Cart() {
  const checked = useCheckedCart()
  const { cart, restaurant, check } = checked
  const { t, k } = useT('customer.cart')
  const navigate = useNavigate()
  const toast = useToast()
  const [clearing, setClearing] = useState(false)
  useCurrency(restaurant?.currency)

  // Keep the cart's prices in step with the menu, and say so when they moved.
  const changed = check.priceChanges.map((l) => `${l.id}:${l.currentPrice}`).join()
  useEffect(() => {
    if (!changed) return
    cart.sync(check.priceChanges.map((l) => ({ id: l.id, name: l.name, price: l.currentPrice })))
    toast.info(k('pricesUpdated'), k('pricesUpdatedBody'))
  }, [changed]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!cart.count) {
    return <EmptyState icon="bag" title={k('empty')} body={k('emptyBody')} action={<ButtonLink to="/eat/discover">{t('customer.discover.title')}</ButtonLink>} />
  }

  const stateLabel = { unavailable: k('soldOut'), removed: k('removed') }

  return (
    <>
      <PageHeader
        title={k('title')}
        description={restaurant ? rich(k('from', { name: restaurant.name }), { link: (s) => <Link key="r" to={`/eat/r/${restaurant.id}`} className="strong">{s}</Link> }) : undefined}
      />
      <div className="r-layout" style={{ marginTop: 0 }}>
        <div className="stack">
          <CartProblems checked={checked} />
          <Card flush>
            <ul aria-label={k('lines')}>
              {check.lines.map((l) => {
                const blocked = l.state === 'unavailable' || l.state === 'removed'
                return (
                  <li key={l.id} className={cx('list-row cart-line', blocked && 'is-blocked')}>
                    <div className="spacer" style={{ minWidth: 0 }}>
                      <p className="strong truncate">{l.name}</p>
                      <p className="text-sm text-muted">
                        {blocked ? <span className="cart-line__flag">{stateLabel[l.state]}</span> : k('each', { price: formatMoney(l.currentPrice) })}
                      </p>
                    </div>
                    {blocked ? (
                      <Button size="sm" variant="ghost" icon="trash" onClick={() => cart.setQuantity(l.id, 0)}>
                        {k('remove')}
                      </Button>
                    ) : (
                      <QtyControl value={l.quantity} onChange={(q) => cart.setQuantity(l.id, q)} label={l.name} />
                    )}
                    <span className="price cart-line__total">{blocked ? '—' : formatMoney(l.currentPrice * l.quantity)}</span>
                  </li>
                )
              })}
            </ul>
          </Card>
          <Field label={k('notes')} hint={k('notesHint', { count: CART_NOTE_LIMIT - cart.notes.length })}>
            <Textarea rows={3} maxLength={CART_NOTE_LIMIT} value={cart.notes} onChange={(e) => cart.setNotes(e.target.value)} />
          </Field>
          <div className="row row--wrap">
            {restaurant && (
              <ButtonLink to={`/eat/r/${restaurant.id}`} variant="ghost" icon="plus">
                {k('addMore')}
              </ButtonLink>
            )}
            <span className="spacer" />
            <Button variant="ghost" onClick={() => setClearing(true)} style={{ color: 'var(--color-danger)' }}>
              {k('clear')}
            </Button>
          </div>
        </div>
        <aside className="r-layout__aside">
          <OrderSummary check={check}>
            <Button block size="lg" trailingIcon="arrowRight" disabled={!checked.ready} loading={!check.checked && !checked.menuFailed} onClick={() => navigate('/eat/checkout')}>
              {k('checkout')}
            </Button>
          </OrderSummary>
        </aside>
      </div>
      <ConfirmDialog
        open={clearing}
        onClose={() => setClearing(false)}
        onConfirm={() => {
          cart.clear()
          setClearing(false)
        }}
        title={k('clearTitle')}
        body={k('clearBody')}
        confirmLabel={k('clear')}
      />
    </>
  )
}
