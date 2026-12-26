// Runs in index.html before the app (scripts/boot.ts). It loads the app's files itself, so the bar of
// the loading screen shows how much is there; what it loaded is then taken from the browser's cache.
;(function (files, styles, modules, entry) {
  var bar = document.querySelector('#splash i')
  var total = files.reduce(function (sum, f) { return sum + f[1] }, 0), loaded = 0
  function add(tag, props) {
    return new Promise(function (resolve, reject) {
      var el = Object.assign(document.createElement(tag), props)
      el.onload = resolve
      el.onerror = reject
      document.head.appendChild(el)
    })
  }
  async function load(file) {
    var res = await fetch(file[0]), reader = res.body.getReader(), got = 0
    for (;;) {
      var part = await reader.read()
      if (part.done) break
      var more = Math.min(part.value.length, file[1] - got)
      got += more
      loaded += more
      bar.style.setProperty('--done', (loaded / total) * 0.8)
    }
  }
  // no connection and nothing kept on this device: try again once there is one
  function again() {
    addEventListener('online', function () { location.reload() })
    setTimeout(function () { location.reload() }, 10000)
  }
  // a file that fails here is loaded by the browser itself below
  Promise.all(files.map(function (f) { return load(f).catch(function () {}) }))
    .then(function () {
      // the rest, opening the address book, has no measure: the bar goes on slowly
      bar.style.setProperty('--pace', '6s')
      bar.style.setProperty('--done', 0.96)
      modules.forEach(function (href) { void add('link', { rel: 'modulepreload', crossOrigin: '', href: href }).catch(function () {}) })
      return Promise.all(styles.map(function (href) { return add('link', { rel: 'stylesheet', crossOrigin: '', href: href }) }))
    })
    .then(function () { return add('script', { type: 'module', crossOrigin: '', src: entry }) })
    .catch(again)
})(__FILES__)
