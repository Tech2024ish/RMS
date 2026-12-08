import { Link } from 'react-router-dom'
import { cx } from '../../utils/cx'
import { Icon } from './Icon'

function classes({ variant = 'primary', size = 'md', block, iconOnly, className }) {
  return cx('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, block && 'btn--block', iconOnly && 'btn--icon', className)
}

/**
 * Variants: primary | secondary | tertiary | ghost | destructive | ink
 * Sizes: sm | md | lg. Pass `icon` for a leading icon and `iconOnly` with
 * `label` for square icon buttons (label becomes the accessible name).
 */
export function Button({
  variant,
  size,
  block,
  icon,
  trailingIcon,
  iconOnly,
  label,
  loading,
  disabled,
  type = 'button',
  className,
  children,
  ...props
}) {
  return (
    <button
      type={type}
      className={classes({ variant, size, block, iconOnly, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      {...props}
    >
      {loading ? <span className="spinner" aria-hidden /> : icon && <Icon name={icon} />}
      {children}
      {!loading && trailingIcon && <Icon name={trailingIcon} />}
    </button>
  )
}

export function ButtonLink({ variant, size, block, icon, trailingIcon, className, children, ...props }) {
  return (
    <Link className={classes({ variant, size, block, className })} {...props}>
      {icon && <Icon name={icon} />}
      {children}
      {trailingIcon && <Icon name={trailingIcon} />}
    </Link>
  )
}
