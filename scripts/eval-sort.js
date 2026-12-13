(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const read = () => Array.from(document.querySelectorAll('.chip')).map((c) => c.textContent.replace('×', '').trim())
  document.querySelector('.hcell[data-key="album"]').click()
  await sleep(150)
  const step1 = read()
  document.querySelector('.hcell[data-key="albumArtist"]').click()
  await sleep(150)
  const step2 = read()
  return { step1, step2 }
})()
