/*
 * Restaurants, members and tables — backend/domain/restaurants/urls.py.
 * `/restaurants/` is scoped to the restaurants the caller OWNS; members and
 * tables return plain arrays (not paginated).
 */
import { fromPublicMenu, toMembership, toRestaurant, toTable } from '../adapters'
import { api } from '../client'
import { fetchAll } from '../pagination'

const base = (rid) => `/restaurants/${rid}`

// -- restaurants (owner only) ------------------------------------------------------

export const listOwned = (owner, options) => fetchAll('/restaurants/', { ...options, adapt: (r) => toRestaurant(r, owner.id) })

const RESTAURANT_FIELDS = ['name', 'description', 'address', 'phone', 'is_active']

/** Sends only fields the API stores; anything else (cuisine, hours…) has nowhere to go. */
function restaurantBody(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([key, value]) => RESTAURANT_FIELDS.includes(key) && value !== undefined))
}

export const createRestaurant = async (owner, fields) => toRestaurant(await api.post('/restaurants/', restaurantBody(fields)), owner.id)
export const updateRestaurant = async (owner, rid, fields) => toRestaurant(await api.patch(`${base(rid)}/`, restaurantBody(fields)), owner.id)

/** Public: active categories and available items of an active restaurant. */
export const publicMenu = async (rid, options) => fromPublicMenu(await api.get(`${base(rid)}/menu/`, { ...options, auth: false }))

// -- members (list: owner and manager; changes: owner) ------------------------------------

export const listMembers = async (rid, options) => (await api.get(`${base(rid)}/members/`, options)).map((m) => toMembership(m, rid))

/** The API takes an existing account's numeric `user_id`; it has no lookup by email. */
export const addMember = async (rid, { user_id, role }) => toMembership(await api.post(`${base(rid)}/members/`, { user_id: Number(user_id), role }), rid)
export const changeMemberRole = async (rid, memberId, role) => toMembership(await api.patch(`${base(rid)}/members/${memberId}/`, { role }), rid)
export const removeMember = (rid, memberId) => api.delete(`${base(rid)}/members/${memberId}/`)

// -- tables (view: all members; changes: owner and manager) ----------------------------------

export const listTables = async (rid, { status, ...options } = {}) =>
  (await api.get(`${base(rid)}/tables/`, { ...options, query: { status } })).map(toTable)

const tableBody = ({ table_number, capacity, status }) => ({
  ...(table_number !== undefined && { table_number: Number(table_number) }),
  ...(capacity !== undefined && { capacity: Number(capacity) }),
  ...(status !== undefined && { status }),
})

export const createTable = async (rid, fields) => toTable(await api.post(`${base(rid)}/tables/`, tableBody(fields)))
export const updateTable = async (rid, tableId, fields) => toTable(await api.patch(`${base(rid)}/tables/${tableId}/`, tableBody(fields)))
/** 400 when a reservation references the table. */
export const deleteTable = (rid, tableId) => api.delete(`${base(rid)}/tables/${tableId}/`)
