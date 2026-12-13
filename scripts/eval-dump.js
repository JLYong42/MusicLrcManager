(async () => {
  const s = window.__mm
  return {
    all: s.all.map((r) => ({ status: r.status, song: r.song && r.song.fileName, lyric: r.lyric && r.lyric.fileName, id: r.id.split('/').slice(-2).join('/') })),
    view: s.view.length,
    dom: Array.from(document.querySelectorAll('.prow')).map((p) => ({
      left: (p.querySelector('.lrow .cell') || {}).textContent,
      mid: (p.querySelector('.mrow') || {}).textContent
    }))
  }
})()
