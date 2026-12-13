(() => {
  const rows = [...document.querySelectorAll('.prow')]
  const long = rows.find((r) => (r.querySelector('.mrow .nm') || {}).textContent?.includes('一个非常'))
  const m = long.querySelector('.mrow')
  const nm = m.querySelector('.nm')
  return {
    title: document.title,
    brand: document.querySelector('.brandname').textContent,
    rows: rows.length,
    nmWidth: Math.round(nm.getBoundingClientRect().width),
    nmScrollWidth: nm.scrollWidth,
    overflowed: nm.scrollWidth > nm.clientWidth + 1,
    rowH: Math.round(long.getBoundingClientRect().height)
  }
})()
