(async () => {
  const bad = await window.api.reveal('/workspace/不存在的歌词.lrc')
  const good = await window.api.reveal('/workspace/fixtures/music/周杰伦/叶惠美/01 - 以父之名.lrc')
  return { bad, good }
})()
