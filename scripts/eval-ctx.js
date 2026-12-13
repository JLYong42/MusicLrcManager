(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const row = Array.from(document.querySelectorAll('.prow')).find((p) => p.dataset.id.endsWith('04 - 你听得到.flac'))
  if (!row) return { error: 'row not found' }
  row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await sleep(300)
  const target = row.querySelector('.mrow') || row.querySelector('.lrow .cell')
  const r = target.getBoundingClientRect()
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.x + 40, clientY: r.y + 8 }))
  await sleep(300)
  return { items: Array.from(document.querySelectorAll('#ctxMenu .item')).map((i) => i.textContent) }
})()
