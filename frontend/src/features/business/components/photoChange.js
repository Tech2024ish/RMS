/** Helpers for the photo picker's value: { file, url, remove } (see PhotoPicker.jsx). */

/** No photo change yet: the value PhotoPicker starts from. */
export const NO_PHOTO_CHANGE = { file: null, url: '', remove: false }

/** True when the picker holds a change (a new file, a link, or a removal) to save. */
export const photoChanged = (value) => Boolean(value.file || value.url.trim() || value.remove)

/** A pasted link is usable when it looks like a web address ("www.site.com/a.jpg" is fine). */
export const photoLinkProblem = (url) => {
  const link = url.trim()
  return link && !/^(https?:\/\/)?[^\s/]+\.[^\s/]+/i.test(link) ? 'linkInvalid' : ''
}

/**
 * Saves the picker's change with the given actions: uploads the file, sends the link for
 * the server to download, or removes the current photo.
 */
export async function savePhotoChange(value, { upload, link, remove }, hadPhoto) {
  if (value.file) return upload(value.file)
  if (value.url.trim()) return link(value.url.trim())
  if (value.remove && hadPhoto) return remove()
}
