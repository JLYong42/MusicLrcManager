'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('api', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),

  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  scan: (root, requestId) => ipcRenderer.invoke('library:scan', { root, requestId }),
  watch: (root) => ipcRenderer.invoke('library:watch', { root }),
  unwatch: () => ipcRenderer.invoke('library:unwatch'),

  readLyric: (path) => ipcRenderer.invoke('lyric:read', { path }),
  saveLyric: (payload) => ipcRenderer.invoke('lyric:save', payload),

  rename: (path, newBase) => ipcRenderer.invoke('file:rename', { path, newBase }),
  trash: (path) => ipcRenderer.invoke('file:trash', { path }),
  openFolder: (path) => ipcRenderer.invoke('file:openFolder', { path }),
  openPath: (path) => ipcRenderer.invoke('file:open', { path }),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', { text }),
  confirm: (options) => ipcRenderer.invoke('dialog:confirm', options),

  setDirty: (dirty) => ipcRenderer.send('editor:dirty', dirty),
  forceQuit: () => ipcRenderer.send('app:force-quit'),
  saveAndQuitSaved: () => ipcRenderer.send('app:save-and-quit-saved'),

  onScanProgress: (cb) => ipcRenderer.on('scan:progress', (_e, data) => cb(data)),
  onFsChanged: (cb) => ipcRenderer.on('library:fs-changed', (_e, data) => cb(data)),
  onSaveAndQuit: (cb) => ipcRenderer.on('editor:save-and-quit', () => cb())
})
