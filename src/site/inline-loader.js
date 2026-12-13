/* Landr site loader line: customer sites copy this file verbatim into an inline <script>.
   Nothing is requested unless the address carries #landr=<t>~<code> or this tab already
   has one in sessionStorage "landr.site"; <t> names the Landr tier that issued the code. */
;(function () {
  var hosts = window.LANDR_SITE_HOSTS || { p: 'https://bw.landr.de', s: 'https://bw-staging.landr.de', d: 'https://bw-dev.landr.de' }
  var value = null
  var m = /(?:^#|&)landr=([^&]*)/.exec(location.hash)
  if (m) {
    try { value = decodeURIComponent(m[1]) } catch (e) { value = null }
  } else {
    try { value = sessionStorage.getItem('landr.site') } catch (e) { value = null }
  }
  var t = /^([a-z])~(.+)$/.exec(value || '')
  var host = t && Object.prototype.hasOwnProperty.call(hosts, t[1]) ? hosts[t[1]] : null
  if (!host) return
  var el = document.createElement('script')
  el.src = host + '/site.js'
  el.async = true
  document.head.appendChild(el)
})()
