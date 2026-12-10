import { useState } from 'react'
import { cx } from '../../utils/cx'
import { Button } from './Button'
import { EmptyState, Skeleton } from './Display'
import { translate as t } from '../../i18n/runtime'

/**
 * Responsive data table: a real <table> from 768px up, stacked record cards
 * below it. Columns: { key, header, render?, align?, mobile?: false, primary? }
 * The `primary` column becomes the card title on mobile.
 */
export function DataTable({ columns, rows, rowKey = 'id', onRowClick, loading, empty, caption }) {
  if (loading) {
    return (
      <div className="stack" style={{ padding: 16 }}>
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} height={36} />
        ))}
      </div>
    )
  }
  if (!rows.length) return empty ?? <EmptyState title={t('ui.empty')} />

  const cell = (col, row) => (col.render ? col.render(row) : row[col.key])
  const primary = columns.find((c) => c.primary) ?? columns[0]
  const secondary = columns.filter((c) => c !== primary && c.mobile !== false)

  return (
    <>
      <div className="data-table__desktop table-wrap">
        <table className="table">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={c.align === 'right' ? 'num' : undefined} style={c.width ? { width: c.width } : undefined}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row[rowKey]}
                className={cx(onRowClick && 'is-clickable')}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
              >
                {columns.map((c) => (
                  <td key={c.key} className={c.align === 'right' ? 'num' : undefined}>
                    {cell(c, row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="data-table__mobile record-list">
        {rows.map((row) => {
          const Tag = onRowClick ? 'button' : 'div'
          return (
            <li key={row[rowKey]}>
              <Tag className="record" type={onRowClick ? 'button' : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                <div className="record__row strong">{cell(primary, row)}</div>
                {secondary.map((c) => (
                  <div key={c.key} className="record__row">
                    <span className="record__label">{c.header}</span>
                    <span>{cell(c, row)}</span>
                  </div>
                ))}
              </Tag>
            </li>
          )
        })}
      </ul>
    </>
  )
}

export function usePagination(rows, pageSize = 10) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pages)
  return {
    page: current,
    pages,
    setPage,
    total: rows.length,
    pageSize,
    slice: rows.slice((current - 1) * pageSize, current * pageSize),
  }
}

export function Pagination({ page, pages, total, pageSize, setPage }) {
  if (total <= pageSize) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <nav className="pagination" aria-label={t('ui.pagination.label')}>
      <span className="tabular">
        {t('ui.pagination.range', { from, to, total })}
      </span>
      <div className="row" style={{ '--gap': '6px' }}>
        <Button variant="secondary" size="sm" icon="chevronLeft" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          {t('ui.pagination.previous')}
        </Button>
        <span className="tabular hide-mobile">
          {t('ui.pagination.page', { page, pages })}
        </span>
        <Button variant="secondary" size="sm" trailingIcon="chevronRight" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          {t('ui.pagination.next')}
        </Button>
      </div>
    </nav>
  )
}

export function Tabs({ tabs, value, onChange, label }) {
  const onKey = (e) => {
    const index = tabs.findIndex((t) => t.value === value)
    if (e.key === 'ArrowRight') onChange(tabs[(index + 1) % tabs.length].value)
    if (e.key === 'ArrowLeft') onChange(tabs[(index - 1 + tabs.length) % tabs.length].value)
  }
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          className="tabs__tab"
          aria-selected={value === t.value}
          tabIndex={value === t.value ? 0 : -1}
          onClick={() => onChange(t.value)}
        >
          {t.label}
          {t.count !== undefined && <span className="segmented__count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
