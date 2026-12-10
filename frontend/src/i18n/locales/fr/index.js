/* fr: every area merged into one message tree. */
import common from './common.js'
import site from './site.js'
import auth from './auth.js'
import business from './business.js'
import admin from './admin.js'
import customer from './customer.js'

export default { ...common, ...site, ...auth, ...business, ...admin, ...customer }
