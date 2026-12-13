/**
 * site.js entry (built by vite.site.config.ts). Sites add this script only
 * when their inline snippet found a code; see README "Site loader seam".
 * The origin is read now: document.currentScript is only set while this runs.
 */
import { boot, widgetOrigin } from './boot'

const origin = widgetOrigin()
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => boot(origin), { once: true })
} else {
  boot(origin)
}
