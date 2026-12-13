(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const target = Array.from(document.querySelectorAll('.prow')).find((p) => p.dataset.id.endsWith('02 - 晴天.flac'))
  if (!target) return { error: 'row not found' }
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await sleep(500)
  const editor = document.getElementById('editor')
  const meta = document.getElementById('edMeta').textContent
  const before = editor.value
  editor.value = before + '[00:30.00]测试追加一行'
  editor.dispatchEvent(new Event('input', { bubbles: true }))
  await sleep(120)
  const dirty = document.getElementById('edState').textContent
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }))
  await sleep(700)
  return { meta, dirty, after: document.getElementById('edState').textContent, len: editor.value.length }
})()
