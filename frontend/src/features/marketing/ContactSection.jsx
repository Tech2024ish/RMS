/*
 * "Contact us": the landing page's single contact point. Info cards (email,
 * phone, hours, location) beside one form that handles both questions and
 * website feedback. Validation lives in ./contact.js. With VITE_CONTACT_URL
 * set, messages are POSTed there; without it they go to the demo database's
 * inbox, which platform admins read under Admin → Messages.
 */
import { useState } from 'react'
import { Alert, Button, Field, Icon, Input, Select, Textarea } from '../../components/ui'
import { useData } from '../../data/store'
import { useI18n } from '../../i18n/I18nProvider'
import { CONTACT_DETAILS, CONTACT_ENDPOINT, CONTACT_LIMITS, CONTACT_TOPICS, contactMailto, createContactController, emptyContact, initialContactState, sendContact } from './contact'

const mapsUrl = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`

function InfoCard({ icon, title, children }) {
  return (
    <li className="contact-card">
      <span className="contact-card__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <div className="contact-card__body">
        <h3>{title}</h3>
        {children}
      </div>
    </li>
  )
}

export default function ContactSection() {
  const { t, lang } = useI18n()
  const { actions } = useData()
  const [values, setValues] = useState(emptyContact)
  const [state, setState] = useState(initialContactState)
  const [controller] = useState(() => createContactController({ onChange: setState }))
  const deliver = CONTACT_ENDPOINT ? sendContact : async (payload) => actions.submitContactMessage(payload)
  const [sent, setSent] = useState(null)
  const submitting = state.status === 'submitting'
  const { email, phone, location } = CONTACT_DETAILS

  const change = (name) => (e) => {
    const next = { ...values, [name]: e.target.value }
    setValues(next)
    controller.edited(next)
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    const draft = { ...values, language: lang }
    setSent(draft)
    if (await controller.submit(draft, deliver)) setValues((v) => ({ ...v, subject: '', message: '' }))
  }

  const error = (field) => state.errors[field] && t(`landing.contact.errors.${field}.${state.errors[field]}`, { max: CONTACT_LIMITS[field] })
  const optional = (label) => (
    <>
      {label} <span className="contact__optional">{t('landing.contact.optional')}</span>
    </>
  )
  const control = { disabled: submitting }

  return (
    <section className="contact-section" id="contact" aria-labelledby="contact-title">
      <div className="container">
        <header className="contact__head" data-reveal>
          <p className="eyebrow">{t('landing.contact.eyebrow')}</p>
          <h2 id="contact-title" className="contact__title">
            {t('landing.contact.title')}
          </h2>
          <p className="contact__lead">{t('landing.contact.lead')}</p>
        </header>

        <div className="contact">
          <ul className="contact__cards" data-reveal>
            <InfoCard icon="mail" title={t('landing.contact.cards.email')}>
              <a href={`mailto:${email}`}>{email}</a>
            </InfoCard>
            {phone && (
              <InfoCard icon="phone" title={t('landing.contact.cards.phone')}>
                <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a>
              </InfoCard>
            )}
            <InfoCard icon="clock" title={t('landing.contact.cards.hours')}>
              <p>{t('landing.contact.cards.hoursValue')}</p>
            </InfoCard>
            {location && (
              <InfoCard icon="pin" title={t('landing.contact.cards.location')}>
                <p>{location}</p>
                <a href={mapsUrl(location)} target="_blank" rel="noreferrer">
                  {t('landing.contact.cards.directions')}
                </a>
              </InfoCard>
            )}
          </ul>

          <form className="card contact__form" onSubmit={onSubmit} noValidate aria-busy={submitting || undefined} data-reveal>
            <div className="contact__row">
              <Field label={t('landing.contact.fields.name')} required error={error('name')}>
                <Input autoComplete="name" value={values.name} onChange={change('name')} maxLength={CONTACT_LIMITS.name} placeholder={t('landing.contact.placeholders.name')} {...control} />
              </Field>
              <Field label={t('landing.contact.fields.email')} required error={error('email')}>
                <Input type="email" autoComplete="email" value={values.email} onChange={change('email')} maxLength={CONTACT_LIMITS.email} placeholder="you@example.com" {...control} />
              </Field>
            </div>

            <div className="contact__row">
              <Field label={optional(t('landing.contact.fields.phone'))} error={error('phone')}>
                <Input type="tel" autoComplete="tel" value={values.phone} onChange={change('phone')} maxLength={CONTACT_LIMITS.phone} placeholder="+250 7XX XXX XXX" {...control} />
              </Field>
              <Field label={t('landing.contact.fields.topic')} error={error('topic')}>
                <Select value={values.topic} onChange={change('topic')} options={CONTACT_TOPICS.map((value) => ({ value, label: t(`landing.contact.topics.${value}`) }))} {...control} />
              </Field>
            </div>

            <Field label={optional(t('landing.contact.fields.subject'))} error={error('subject')}>
              <Input value={values.subject} onChange={change('subject')} maxLength={CONTACT_LIMITS.subject} placeholder={t('landing.contact.placeholders.subject')} {...control} />
            </Field>

            <Field
              label={t('landing.contact.fields.message')}
              required
              error={error('message')}
              hint={t('landing.contact.count', { count: values.message.trim().length, max: CONTACT_LIMITS.message })}
            >
              <Textarea rows={5} value={values.message} onChange={change('message')} readOnly={submitting} maxLength={CONTACT_LIMITS.message} placeholder={t('landing.contact.placeholders.message')} />
            </Field>

            {state.status === 'success' && (
              <Alert tone="success" title={t('landing.contact.successTitle')}>
                {t(CONTACT_ENDPOINT ? 'landing.contact.successBody' : 'landing.contact.successBodyDemo')}
              </Alert>
            )}
            {state.status === 'error' && (
              <Alert tone="danger" title={t(`landing.contact.failure.${state.reason}`)}>
                {t('landing.contact.fallback')}{' '}
                <a className="contact__mail" href={contactMailto(sent ?? values, t('landing.contact.mailSubject'), email)}>
                  {email}
                </a>
              </Alert>
            )}

            <div className="contact__footer">
              <p className="contact__note">{t('landing.contact.privacy')}</p>
              <Button type="submit" icon="mail" loading={submitting} className="btn--pill">
                {submitting ? t('landing.contact.sending') : t('landing.contact.send')}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </section>
  )
}
