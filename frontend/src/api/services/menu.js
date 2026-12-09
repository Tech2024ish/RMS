/*
 * Menu management — backend/domain/menu. OWNER ONLY: for anyone else these
 * lists are empty, so other roles read the public menu (restaurants.publicMenu).
 */
import { toCategory, toMenuItem } from '../adapters'
import { api } from '../client'
import { fetchAll } from '../pagination'

export const listCategories = (rid, options) => fetchAll('/menu/categories/', { ...options, query: { restaurant: rid }, adapt: toCategory })
export const listItems = (rid, options) => fetchAll('/menu/items/', { ...options, query: { restaurant: rid }, adapt: toMenuItem })

const categoryBody = (rid, { name, description, position, is_active }) => ({
  restaurant: rid,
  ...(name !== undefined && { name }),
  ...(description !== undefined && { description }),
  ...(position !== undefined && { position }),
  ...(is_active !== undefined && { is_active }),
})

export const createCategory = async (rid, fields) => toCategory(await api.post('/menu/categories/', categoryBody(rid, fields)))
export const updateCategory = async (rid, id, fields) => toCategory(await api.patch(`/menu/categories/${id}/`, categoryBody(rid, fields)))
/** Deleting a category deletes its dishes (CASCADE). */
export const deleteCategory = (id) => api.delete(`/menu/categories/${id}/`)

const itemBody = ({ category, name, description, price, is_available }) => ({
  ...(category !== undefined && { category: Number(category) }),
  ...(name !== undefined && { name }),
  ...(description !== undefined && { description }),
  ...(price !== undefined && { price: Number(price).toFixed(2) }),
  ...(is_available !== undefined && { is_available }),
})

export const createItem = async (fields) => toMenuItem(await api.post('/menu/items/', itemBody(fields)))
export const updateItem = async (id, fields) => toMenuItem(await api.patch(`/menu/items/${id}/`, itemBody(fields)))
export const deleteItem = (id) => api.delete(`/menu/items/${id}/`)
