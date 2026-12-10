/*
 * Guest reviews on a restaurant page. Anyone can read them; a signed-in guest
 * who has ordered from or visited the restaurant can leave or edit one.
 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, ConfirmDialog, EmptyState, Field, Icon, StarIcon, Textarea, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatDate } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'
import { translate } from '../../../i18n/runtime'

function Stars({ value, size = 16 }) {
  return (
    <span className="row" style={{ '--gap': '2px', color: 'var(--color-warning)' }} aria-label={translate('customer.reviews.outOf5', { value })}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} style={{ opacity: n <= value ? 1 : 0.25, display: 'inline-flex' }}>
          <StarIcon size={size} />
        </span>
      ))}
    </span>
  )
}

function StarPicker({ value, onChange }) {
  return (
    <div className="row" role="radiogroup" aria-label={translate('customer.reviews.rating')} style={{ '--gap': '4px' }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={translate('customer.reviews.stars', { count: n })}
          onClick={() => onChange(n)}
          style={{ color: 'var(--color-warning)', opacity: n <= value ? 1 : 0.3, background: 'none', border: 0, padding: 2, cursor: 'pointer' }}
        >
          <StarIcon size={26} />
        </button>
      ))}
    </div>
  )
}

function ReviewForm({ restaurantId, existing, onDone }) {
  const { actions } = useData()
  const { t, k } = useT('customer.reviews')
  const toast = useToast()
  const [rating, setRating] = useState(existing?.rating ?? 0)
  const [comment, setComment] = useState(existing?.comment ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (!rating) return setError(k('chooseStars'))
    setBusy(true)
    const ok = await attempt(() => actions.postReview(restaurantId, { rating, comment: comment.trim() }), {
      toast,
      setErrors: (errs) => setError(errs.detail ?? Object.values(errs)[0]),
      success: existing ? k('updated') : k('thanks'),
    })
    setBusy(false)
    if (ok) onDone()
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <StarPicker value={rating} onChange={setRating} />
      <Field label={k('yours')} hint={k('hint')} error={error}>
        <Textarea rows={3} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <div className="row" style={{ '--gap': '8px' }}>
        <Button type="submit" loading={busy}>
          {existing ? k('update') : k('post')}
        </Button>
        {existing && (
          <Button type="button" variant="ghost" onClick={onDone}>
            {t('ui.cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}

export function Reviews({ restaurant }) {
  const { db, user, session, actions } = useData()
  const { t, k } = useT('customer.reviews')
  const toast = useToast()
  const { loadReviews } = actions
  const rid = restaurant.id
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  useEffect(() => {
    loadReviews?.(rid).catch(() => {})
  }, [loadReviews, rid])

  const reviews = db.reviews?.[rid] ?? []
  const isGuest = session?.experience === 'customer'
  const mine = isGuest ? db.myReviews?.find((r) => r.restaurant_id === rid) : null
  const canReview = isGuest && db.reviewable?.includes(rid)
  const others = reviews.filter((r) => r.id !== mine?.id)

  return (
    <Card title={k('title')} subtitle={restaurant.review_count ? k('average', { count: restaurant.review_count, rating: restaurant.rating?.toFixed(1) }) : k('none')}>
      <div className="stack" style={{ '--gap': '20px' }}>
        {mine && !editing && (
          <div className="stack" style={{ '--gap': '6px', padding: 12, borderRadius: 'var(--radius-md)', background: 'var(--color-surface-muted)' }}>
            <div className="row row--between">
              <span className="strong text-sm">{k('yours')}</span>
              <span className="row" style={{ '--gap': '4px' }}>
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  {t('ui.edit')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(true)} style={{ color: 'var(--color-danger)' }}>
                  {t('ui.delete')}
                </Button>
              </span>
            </div>
            <Stars value={mine.rating} />
            {mine.comment && <p className="text-sm">{mine.comment}</p>}
          </div>
        )}
        {(editing || (canReview && !mine)) && <ReviewForm restaurantId={rid} existing={editing ? mine : null} onDone={() => setEditing(false)} />}
        {!isGuest && (
          <p className="text-sm text-muted">
            {rich(k('signIn'), { link: (s) => <Link key="l" to="/sign-in" style={{ color: 'var(--color-primary)' }}>{s}</Link> })}
          </p>
        )}
        {isGuest && !canReview && !mine && <p className="text-sm text-muted">{k('afterVisit')}</p>}

        {others.length === 0 && !mine ? (
          <EmptyState icon="star" title={k('first')} />
        ) : (
          <ul className="stack" style={{ '--gap': '16px', listStyle: 'none', padding: 0, margin: 0 }}>
            {others.map((r) => (
              <li key={r.id} className="stack" style={{ '--gap': '4px' }}>
                <div className="row row--between">
                  <span className="row" style={{ '--gap': '8px' }}>
                    <Icon name="user" size={16} />
                    <span className="strong text-sm">{r.author}</span>
                  </span>
                  <span className="text-xs text-subtle">{formatDate(r.created_at)}</span>
                </div>
                <Stars value={r.rating} size={14} />
                {r.comment && <p className="text-sm">{r.comment}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {user && (
        <ConfirmDialog
          open={removing}
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await attempt(() => actions.deleteReview(mine), { toast, success: k('deleted') })
            setRemoving(false)
          }}
          title={k('deleteTitle')}
          body={k('deleteBody')}
          confirmLabel={k('deleteConfirm')}
        />
      )}
    </Card>
  )
}
