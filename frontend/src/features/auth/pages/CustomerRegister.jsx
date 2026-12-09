import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Alert, Button, Checkbox, Field, Icon, Input, PasswordInput, rules, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { AuthLayout } from '../AuthLayout'

export function CustomerRegister() {
  const { actions } = useData()
  const navigate = useNavigate()
  const form = useForm(
    { first_name: '', last_name: '', email: '', password: '', terms: false },
    schema({
      first_name: rules.required('First name'),
      email: rules.email,
      password: rules.password,
      terms: (v) => (!v ? 'Please accept the terms to continue.' : ''),
    }),
  )
  const submit = form.handleSubmit(async ({ first_name, last_name, email, password }) => {
    const values = { first_name, last_name, email, password }
    const ok = await attempt(() => actions.register({ ...values, kind: 'customer' }), { setErrors: form.setErrors })
    // The API has no email verification step: the account is active immediately.
    if (ok) navigate('/welcome', { replace: true })
  })
  return (
    <AuthLayout variant="customer">
      <h1 className="auth__title">Create your account</h1>
      <p className="auth__subtitle">Save favourites, book tables and track orders.</p>
      <form className="form-grid form-grid--2" style={{ marginTop: 32 }} onSubmit={submit} noValidate>
        {form.errors.detail && (
          <div className="span-2">
            <Alert tone="danger" title="Could not create your account">{form.errors.detail}</Alert>
          </div>
        )}
        <Field label="First name" required error={form.errors.first_name}>
          <Input autoComplete="given-name" {...form.bind('first_name')} />
        </Field>
        <Field label="Last name">
          <Input autoComplete="family-name" {...form.bind('last_name')} />
        </Field>
        <Field label="Email" required error={form.errors.email} className="span-2">
          <Input type="email" autoComplete="email" {...form.bind('email')} />
        </Field>
        <Field label="Password" required error={form.errors.password} hint="At least 8 characters with letters and numbers. Avoid common passwords and your name or email." className="span-2">
          <PasswordInput autoComplete="new-password" {...form.bind('password')} />
        </Field>
        <div className="span-2">
          <Checkbox label="I agree to the Terms of Service and Privacy Policy" checked={form.values.terms} onChange={(e) => form.set('terms', e.target.checked)} />
          {form.errors.terms && <p className="field__error" style={{ marginTop: 6 }}>{form.errors.terms}</p>}
        </div>
        <Button type="submit" size="lg" block className="span-2">
          Create account
        </Button>
      </form>
      <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>
        Already have an account? <Link to="/sign-in" className="strong" style={{ color: 'var(--color-primary)' }}>Sign in</Link>
      </p>
    </AuthLayout>
  )
}

const CUISINES = [
  ['Mediterranean', 'leaf'],
  ['Asian', 'fish'],
  ['Indian', 'flame'],
  ['Pizza', 'utensils'],
  ['Japanese', 'fish'],
  ['Steakhouse', 'flame'],
  ['Burgers', 'utensils'],
  ['Healthy', 'leaf'],
  ['Coffee & brunch', 'coffee'],
]

/** Profile setup after customer registration. */
export function Welcome() {
  const { user, actions } = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const [likes, setLikes] = useState([])
  const [phone, setPhone] = useState('')
  const [updates, setUpdates] = useState(true)
  if (!user) return <Navigate to="/register" replace />
  const toggle = (c) => setLikes((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]))
  const finish = () => {
    attempt(() => actions.updateProfile({ preferences: { cuisines: likes, updates }, phone }), { toast, success: [`Welcome, ${user.first_name}!`, 'Your recommendations are ready.'] })
    navigate('/eat')
  }
  return (
    <AuthLayout variant="customer">
      <p className="eyebrow">Step 2 of 2</p>
      <h1 className="auth__title" style={{ marginTop: 8 }}>What do you love to eat?</h1>
      <p className="auth__subtitle">Pick a few. We use them to recommend restaurants and dishes.</p>
      <div className="choice-grid" style={{ marginTop: 24 }}>
        {CUISINES.map(([c, icon]) => (
          <button key={c} type="button" className="choice" aria-pressed={likes.includes(c)} onClick={() => toggle(c)}>
            <Icon name={icon} />
            <span className="strong text-sm">{c}</span>
          </button>
        ))}
      </div>
      <div className="stack" style={{ marginTop: 24 }}>
        <Field label="Mobile number" hint="Optional. Used for booking reminders.">
          <Input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Checkbox label="Send me booking reminders and order updates" checked={updates} onChange={(e) => setUpdates(e.target.checked)} />
        <div className="row">
          <Button variant="ghost" onClick={() => navigate('/eat')}>
            Skip for now
          </Button>
          <span className="spacer" />
          <Button size="lg" onClick={finish} trailingIcon="arrowRight">
            Start exploring
          </Button>
        </div>
      </div>
    </AuthLayout>
  )
}
