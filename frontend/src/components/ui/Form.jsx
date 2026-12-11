import { Children, cloneElement, isValidElement, useId, useState } from 'react'
import { cx } from '../../utils/cx'
import { Icon } from './Icon'
import { translate as t } from '../../i18n/runtime'

/**
 * Wraps one control with its label, hint and error and wires the
 * accessibility attributes (id, aria-describedby, aria-invalid) onto it.
 */
export function Field({ label, hint, error, required, className, labelAction, children }) {
  const autoId = useId()
  const child = Children.only(children)
  const id = (isValidElement(child) && child.props.id) || autoId
  const describedBy = [hint && !error && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className={cx('field', className)}>
      <div className="field__label">
        <label htmlFor={id}>
          {label}
          {required && <span className="field__required" aria-hidden>*</span>}
        </label>
        {labelAction}
      </div>
      {cloneElement(child, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        required: child.props.required ?? required,
      })}
      {hint && !error && (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

export function Input({ className, icon, trailing, ...props }) {
  if (!icon && !trailing) return <input className={cx('input', className)} {...props} />
  return (
    <div className="input-wrap">
      {icon && (
        <span className="input-wrap__icon">
          <Icon name={icon} />
        </span>
      )}
      <input className={cx('input', className)} style={trailing ? { paddingRight: 44 } : undefined} {...props} />
      {trailing && <span className="input-wrap__trailing">{trailing}</span>}
    </div>
  )
}

export function PasswordInput(props) {
  const [visible, setVisible] = useState(false)
  return (
    <Input
      type={visible ? 'text' : 'password'}
      autoComplete="current-password"
      {...props}
      trailing={
        <button
          type="button"
          className="btn btn--ghost btn--icon btn--sm"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? t('ui.hidePassword') : t('ui.showPassword')}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} />
        </button>
      }
    />
  )
}

export function SearchInput({ label = t('ui.search'), ...props }) {
  return <Input type="search" icon="search" aria-label={label} placeholder={`${label}…`} {...props} />
}

export function Textarea({ className, ...props }) {
  return <textarea className={cx('textarea', className)} {...props} />
}

export function Select({ className, options, children, ...props }) {
  return (
    <select className={cx('select', className)} {...props}>
      {options
        ? options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))
        : children}
    </select>
  )
}

export function Checkbox({ label, description, className, ...props }) {
  return (
    <label className={cx('checkbox', className)}>
      <input type="checkbox" {...props} />
      <span>
        <span className="strong">{label}</span>
        {description && <span className="field__hint" style={{ display: 'block' }}>{description}</span>}
      </span>
    </label>
  )
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  )
}

export function SegmentedControl({ value, onChange, options, label, className }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('segmented', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className="segmented__option"
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="segmented__count">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

/**
 * Minimal form-state hook: values, per-field errors, a validator run on
 * submit and on blur after the first submit attempt.
 */
export function useForm(initial, validate) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState({})
  const [submitted, setSubmitted] = useState(false)

  const set = (name, value) => {
    setValues((v) => {
      const next = { ...v, [name]: value }
      if (submitted && validate) setErrors(validate(next))
      return next
    })
  }

  const bind = (name) => ({
    name,
    value: values[name] ?? '',
    onChange: (e) => set(name, e.target.type === 'checkbox' ? e.target.checked : e.target.value),
  })

  const handleSubmit = (onValid) => (e) => {
    e.preventDefault()
    setSubmitted(true)
    const found = validate ? validate(values) : {}
    setErrors(found)
    // Returned so callers can await async handlers (API actions return promises).
    return Object.keys(found).length === 0 ? onValid(values) : undefined
  }

  return { values, set, setValues, errors, setErrors, bind, handleSubmit, reset: () => setValues(initial) }
}

// Messages are looked up when a rule runs, so they follow the current language.
export const rules = {
  email: (v) => (!v ? t('validation.emailRequired') : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : t('validation.emailInvalid')),
  required: (label) => (v) => (v === undefined || v === null || String(v).trim() === '' ? t('validation.required', { label }) : ''),
  password: (v) =>
    !v ? t('validation.passwordRequired') : v.length < 8 ? t('validation.passwordLength') : /\d/.test(v) && /[a-zA-Z]/.test(v) ? '' : t('validation.passwordMix'),
  /** Confirmation field: must repeat the value of `field` (e.g. rules.matches('password')). */
  matches: (field) => (v, all) => (!v ? t('validation.confirmRequired') : v !== all?.[field] ? t('validation.passwordMismatch') : ''),
}

/** Build a validate() from a { field: rule | rule[] } map. */
export function schema(map) {
  return (values) => {
    const errors = {}
    for (const [field, ruleList] of Object.entries(map)) {
      for (const rule of [].concat(ruleList)) {
        const message = rule(values[field], values)
        if (message) {
          errors[field] = message
          break
        }
      }
    }
    return errors
  }
}
