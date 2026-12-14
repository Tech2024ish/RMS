import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, DataTable, EmptyState, PageHeader, Pagination, SearchInput, SegmentedControl, StatCard, StatusBadge, usePagination } from '../../../components/ui'
import { useData } from '../../../data/store'
import { useT } from '../../../i18n/I18nProvider'
import { formatDate } from '../../../utils/format'
import { ReviewActions } from '../components/PlatformControls'

/** Every guest review on the platform: hide, show again or delete. */
export default function Reviews() {
  const { db, version } = useData()
  const { t, k } = useT('admin.controls')
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [state, setState] = useState('all')
  const rows = useMemo(() => [...(db.reviews ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)), [db, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const visible = rows.filter(
    (r) =>
      (state === 'all' || (state === 'hidden') === r.hidden) &&
      `${r.restaurant_name} ${r.customer_email} ${r.customer_name} ${r.comment}`.toLowerCase().includes(query.toLowerCase()),
  )
  const pager = usePagination(visible, 15)
  const hiddenCount = rows.filter((r) => r.hidden).length
  const average = rows.length ? (rows.reduce((s, r) => s + r.rating, 0) / rows.length).toFixed(1) : '—'

  return (
    <>
      <PageHeader title={t('admin.nav.reviews')} description={k('reviewsDescription')} />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('reviewsTotal')} icon="star" value={rows.length} />
        <StatCard label={k('visibleReviews')} icon="eye" value={rows.length - hiddenCount} />
        <StatCard label={k('hiddenReviews')} icon="eyeOff" value={hiddenCount} />
        <StatCard label={k('averageRating')} icon="trend" value={average} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label={k('searchReviews')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label={k('visibility')}
            value={state}
            onChange={setState}
            options={[
              { value: 'all', label: t('ui.all') },
              { value: 'visible', label: k('visibleReviews') },
              { value: 'hidden', label: k('hiddenReviews'), count: hiddenCount },
            ]}
          />
        </div>
        <DataTable
          caption={t('admin.nav.reviews')}
          rows={pager.slice}
          onRowClick={(r) => navigate(`/admin/restaurants/${r.restaurant_id}`)}
          empty={<EmptyState icon="star" title={k('noReviews')} />}
          columns={[
            {
              key: 'review',
              header: k('review'),
              primary: true,
              render: (r) => (
                <span>
                  <span className="strong" style={{ display: 'block' }}>{'★'.repeat(r.rating)}</span>
                  <span className="text-xs text-muted">{r.comment || '—'}</span>
                </span>
              ),
            },
            { key: 'restaurant', header: t('admin.restaurants.col.restaurant'), render: (r) => r.restaurant_name },
            { key: 'guest', header: k('guest'), render: (r) => r.customer_name || r.customer_email },
            { key: 'status', header: k('visibility'), render: (r) => <StatusBadge status={r.hidden ? 'hidden' : 'visible'} /> },
            { key: 'date', header: k('posted'), mobile: false, render: (r) => formatDate(r.created_at) },
            { key: 'actions', header: <span className="sr-only">{k('actions')}</span>, align: 'right', render: (r) => <ReviewActions review={r} /> },
          ]}
        />
        <Pagination {...pager} />
      </Card>
    </>
  )
}
