(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  document.querySelector('#filterSeg button[data-filter="all"]').click()
  await sleep(200)
  document.getElementById('btnTheme').click()
  await sleep(300)
  return { theme: document.documentElement.getAttribute('data-theme'), bg: getComputedStyle(document.body).backgroundColor }
})()
