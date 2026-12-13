(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  document.querySelector('#filterSeg button[data-filter="unmatched"]').click()
  await sleep(300)
  return {
    rows: document.querySelectorAll('.prow').length,
    tagWarn: document.querySelectorAll('.tag').length,
    tagBlue: document.querySelectorAll('.tag.blue').length,
    counts: document.querySelector('#statusCounts').textContent
  }
})()
