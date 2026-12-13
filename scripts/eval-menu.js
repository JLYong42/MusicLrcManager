(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const row = document.querySelector('.prow')
  const target = row.querySelector('.lrow .cell') || row
  const r = target.getBoundingClientRect()
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.x + 40, clientY: r.y + 8 }))
  await sleep(250)
  return { items: Array.from(document.querySelectorAll('#ctxMenu .item')).map((i) => i.textContent) }
})()
