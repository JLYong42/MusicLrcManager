(() => {
  const rows = [...document.querySelectorAll('.prow')]
  const long = rows.find((r) => (r.querySelector('.mrow .nm') || {}).textContent?.includes('一个非常'))
  if (!long) return { error: 'long row not found' }
  const m = long.querySelector('.mrow')
  const nm = m.querySelector('.nm')
  const cs = getComputedStyle(nm)
  return {
    rowH: Math.round(long.getBoundingClientRect().height),
    mrowH: Math.round(m.getBoundingClientRect().height),
    nmH: Math.round(nm.getBoundingClientRect().height),
    whiteSpace: cs.whiteSpace,
    overflow: cs.overflow,
    textOverflow: cs.textOverflow,
    clientW: m.clientWidth,
    scrollW: m.scrollWidth,
    midW: Math.round(m.getBoundingClientRect().width)
  }
})()
