import { useEffect, useRef, useState } from 'react'
import { Button, Field, Icon, Input } from '../../../components/ui'
import { fetchImageUrl } from '../../../data/api'
import { useT } from '../../../i18n/I18nProvider'
import { photoLinkProblem } from './photoChange'

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PHOTO_MAX_BYTES = 5 * 1024 * 1024

/**
 * Choose, replace or remove a photo: upload a file or paste a link to one. The change is
 * only kept in ``value``; the caller saves it (see savePhotoChange in photoChange.js).
 * ``current`` is the saved photo's URL; ``privateSrc`` instead names a team-only photo
 * that is loaded with the user's sign-in (see PrivateImage).
 */
export function PhotoPicker({ label, hint, pending, current, privateSrc, value, onChange, error, icon = 'package' }) {
  const { t, k } = useT('business.photo')
  const input = useRef(null)
  const [preview, setPreview] = useState(null)
  const [problem, setProblem] = useState('')
  const [linkBroken, setLinkBroken] = useState(false)
  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  const choose = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!PHOTO_TYPES.includes(file.type)) return setProblem(k('type'))
    if (file.size > PHOTO_MAX_BYTES) return setProblem(k('size'))
    setProblem('')
    setPreview(URL.createObjectURL(file))
    onChange({ file, url: '', remove: false })
  }
  const typeLink = (e) => {
    const url = e.target.value
    setPreview(null)
    setLinkBroken(false)
    const bad = photoLinkProblem(url)
    setProblem(bad ? k(bad) : '')
    onChange({ file: null, url, remove: false })
  }
  const clear = () => {
    setProblem('')
    setPreview(null)
    onChange({ file: null, url: '', remove: true })
  }

  const link = value.url.trim() && !photoLinkProblem(value.url) ? (/^https?:\/\//i.test(value.url.trim()) ? value.url.trim() : `https://${value.url.trim()}`) : ''
  const saved = value.remove ? null : current || privateSrc
  const fresh = preview ?? (link && !linkBroken ? link : null)
  const shown = fresh ?? saved
  const placeholder = <Icon name={icon} size={24} />
  return (
    <Field label={label} hint={hint} error={problem || error}>
      <div className="stack" style={{ '--gap': '12px' }}>
        <div className="dish-photo-picker">
          <div className="dish-photo-picker__preview">
            {fresh ? (
              <img src={fresh} alt="" onError={() => link && setLinkBroken(true)} />
            ) : saved && !current ? (
              <PrivateImage src={privateSrc} fallback={placeholder} />
            ) : saved ? (
              <img src={saved} alt="" />
            ) : (
              placeholder
            )}
          </div>
          <input ref={input} type="file" accept={PHOTO_TYPES.join(',')} hidden onChange={choose} />
          <div className="stack" style={{ '--gap': '8px' }}>
            <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap' }}>
              <Button variant="secondary" size="sm" icon="upload" onClick={() => input.current?.click()}>
                {shown ? k('replace') : k('add')}
              </Button>
              {(shown || value.url) && (
                <Button variant="ghost" size="sm" icon="trash" onClick={clear}>
                  {t('ui.remove')}
                </Button>
              )}
            </div>
            {pending && (value.file || value.url.trim() || (value.remove && (current || privateSrc))) && <p className="text-xs text-subtle">{pending}</p>}
          </div>
        </div>
        <div className="stack" style={{ '--gap': '4px' }}>
          <Input type="url" inputMode="url" value={value.url} onChange={typeLink} placeholder={k('linkPlaceholder')} aria-label={k('or')} />
          <p className="text-xs text-subtle">
            {k('or')}. {k('linkHint')}
          </p>
        </div>
      </div>
    </Field>
  )
}

/**
 * A photo only the restaurant's team may see (e.g. an inventory photo), loaded with the
 * user's sign-in. Shows ``fallback`` while loading, without a photo, or if it fails.
 */
export function PrivateImage({ src, alt = '', className, style, fallback = null }) {
  const [loaded, setLoaded] = useState({ src: null, url: null })
  useEffect(() => {
    if (!src) return undefined
    let url = null
    let cancelled = false
    fetchImageUrl(src)
      .then((objectUrl) => {
        url = objectUrl
        if (cancelled) URL.revokeObjectURL(objectUrl)
        else setLoaded({ src, url: objectUrl })
      })
      .catch(() => !cancelled && setLoaded({ src, url: null }))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [src])
  const url = src && loaded.src === src ? loaded.url : null
  return url ? <img src={url} alt={alt} className={className} style={style} /> : fallback
}
