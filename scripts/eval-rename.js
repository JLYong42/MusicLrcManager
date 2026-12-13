(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const row = Array.from(document.querySelectorAll('.prow')).find((p) => p.dataset.id.endsWith('03 - 东风破.flac'))
  if (!row) return { error: 'row not found' }
  row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await sleep(300)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }))
  await sleep(300)
  const input = document.querySelector('.renameInput')
  if (!input) return { error: 'no input' }
  input.value = '03 - 东风破 改'
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await sleep(1200)
  return {
    rows: Array.from(document.querySelectorAll('.prow')).map((p) => p.dataset.id.split('/').pop()),
    toast: document.getElementById('toast').textContent,
    counts: document.getElementById('statusCounts').textContent
  }
})()
