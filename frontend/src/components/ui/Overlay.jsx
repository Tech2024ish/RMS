/* Modal, Drawer, ConfirmDialog and DropdownMenu. */
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../../utils/cx'
import { Button } from './Button'
import { Icon } from './Icon'
import { translate as t } from '../../i18n/runtime'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Escape closes, focus is trapped inside and restored on close, body scroll locks. */
function useDialogBehaviour(open, onClose, panelRef) {
  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    const panel = panelRef.current
    const first = panel?.querySelector('[data-autofocus]') ?? panel?.querySelector(FOCUSABLE)
    first?.focus()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
      if (e.key === 'Tab' && panel) {
        const items = [...panel.querySelectorAll(FOCUSABLE)]
        if (items.length === 0) return
        const [head, tail] = [items[0], items[items.length - 1]]
        if (e.shiftKey && document.activeElement === head) {
          e.preventDefault()
          tail.focus()
        } else if (!e.shiftKey && document.activeElement === tail) {
          e.preventDefault()
          head.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open, onClose, panelRef])
}

export function Modal({ open, onClose, title, description, footer, width, children, variant = 'modal' }) {
  const panelRef = useRef(null)
  const titleId = useId()
  useDialogBehaviour(open, onClose, panelRef)
  if (!open) return null
  const isDrawer = variant === 'drawer'
  return createPortal(
    <div className={cx('overlay', isDrawer && 'drawer-overlay')} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        className={isDrawer ? 'drawer' : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={width ? { [isDrawer ? '--drawer-width' : '--modal-width']: `${width}px` } : undefined}
      >
        <div className="modal__header">
          <div>
            <h2 id={titleId} className="modal__title">
              {title}
            </h2>
            {description && <p className="modal__description">{description}</p>}
          </div>
          <Button variant="ghost" size="sm" iconOnly icon="x" label={t('ui.close')} onClick={onClose} />
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div className="modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer(props) {
  return <Modal variant="drawer" {...props} />
}

/** Every destructive or high-impact action goes through this dialog. */
export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel, tone = 'danger', loading }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            {t('ui.cancel')}
          </Button>
          <Button variant={tone === 'danger' ? 'destructive' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel ?? t('ui.confirm')}
          </Button>
        </>
      }
    >
      <div className={cx('confirm__icon', tone === 'warning' && 'confirm__icon--warning')}>
        <Icon name="alert" size={20} />
      </div>
      <div className="text-muted text-sm">{body}</div>
    </Modal>
  )
}

/**
 * items: [{ label, icon, onClick, danger }] | { divider: true } | { heading }
 */
export function DropdownMenu({ trigger, items, align = 'right', label = t('common.openMenu') }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    ref.current?.querySelector('[role="menuitem"]')?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onMenuKey = (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    const items = [...ref.current.querySelectorAll('[role="menuitem"]')]
    const index = items.indexOf(document.activeElement)
    const next = e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <div className="menu-anchor" ref={ref}>
      {trigger ? (
        trigger({ open, toggle: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu', 'aria-controls': menuId })
      ) : (
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          icon="more"
          label={label}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation()
            setOpen((o) => !o)
          }}
        />
      )}
      {open && (
        <div id={menuId} className={cx('menu', align === 'left' && 'menu--left')} role="menu" onKeyDown={onMenuKey}>
          {items.map((item, i) => {
            if (item.divider) return <div key={i} className="menu__divider" role="separator" />
            if (item.heading) return <div key={i} className="menu__label">{item.heading}</div>
            return (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={cx('menu__item', item.danger && 'menu__item--danger')}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen(false)
                  item.onClick?.()
                }}
              >
                {item.icon && <Icon name={item.icon} />}
                {item.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
