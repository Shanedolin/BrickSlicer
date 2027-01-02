import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { AppApi, DownloadProgress, Progress } from '../shared/types'

/** Listens on a channel; the returned function stops listening. */
function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, value: T): void => listener(value)
  ipcRenderer.on(channel, handler)
  return () => void ipcRenderer.removeListener(channel, handler)
}

const api: AppApi = {
  about: () => ipcRenderer.invoke('app:about'),
  saveIDither: (request, printer) => ipcRenderer.invoke('plates:idither', request, printer),
  dragIDither: (filePath) => ipcRenderer.send('plates:dragIDither', filePath),
  pickFile: () => ipcRenderer.invoke('project:pick'),
  openFile: (filePath) => ipcRenderer.invoke('project:open', filePath),
  openDropped: (file) => ipcRenderer.invoke('project:open', webUtils.getPathForFile(file)),
  recentProjects: () => ipcRenderer.invoke('project:recent'),
  resolveParts: (parts) => ipcRenderer.invoke('parts:resolve', parts),
  onResolveProgress: (listener) => subscribe<Progress>('parts:progress', listener),
  choosePart: (part, ldrawId) => ipcRenderer.invoke('parts:choose', part, ldrawId),
  partMesh: (ldrawId) => ipcRenderer.invoke('parts:mesh', ldrawId),
  importStl: (part) => ipcRenderer.invoke('parts:importStl', part),
  filaments: () => ipcRenderer.invoke('filaments:get'),
  saveFilaments: (settings) => ipcRenderer.invoke('filaments:save', settings),
  libraryInfo: () => ipcRenderer.invoke('library:info'),
  updateLibrary: () => ipcRenderer.invoke('library:update'),
  cancelUpdate: () => ipcRenderer.invoke('library:cancel'),
  onUpdateProgress: (listener) => subscribe<DownloadProgress>('library:progress', listener),
  checkParts: (ldrawIds) => ipcRenderer.invoke('print:check', ldrawIds),
  onCheckProgress: (listener) => subscribe<Progress>('print:checkProgress', listener),
  printModel: (ldrawId, fit, turn) => ipcRenderer.invoke('print:model', ldrawId, fit, turn),
  exportStl: (request) => ipcRenderer.invoke('print:export', request),
  cancelExport: () => ipcRenderer.invoke('print:cancelExport'),
  onExportProgress: (listener) => subscribe<Progress>('print:exportProgress', listener),
  saveTestCard: () => ipcRenderer.invoke('print:testCard'),
  hasBambuStudio: () => ipcRenderer.invoke('bambu:installed'),
  openInBambuStudio: (filePath) => ipcRenderer.invoke('bambu:open', filePath),
  showInFolder: (filePath) => ipcRenderer.invoke('file:show', filePath),
  fitState: () => ipcRenderer.invoke('fit:get'),
  saveFitState: (state) => ipcRenderer.invoke('fit:save', state),
  plateSetup: () => ipcRenderer.invoke('plates:setup'),
  savePlateSettings: (settings) => ipcRenderer.invoke('plates:save', settings),
  planPlates: (request) => ipcRenderer.invoke('plates:plan', request),
  saveProjects: (request) => ipcRenderer.invoke('plates:projects', request),
  savePlateStls: (request) => ipcRenderer.invoke('plates:stls', request),
  openPlates: (request, together) => ipcRenderer.invoke('plates:open', request, together),
  cancelPlates: () => ipcRenderer.invoke('plates:cancel'),
  onPlateProgress: (listener) => subscribe<Progress>('plates:progress', listener),
  estimatePlates: (request) => ipcRenderer.invoke('plates:estimate', request),
  cancelEstimate: () => ipcRenderer.invoke('plates:cancelEstimate'),
  onEstimateProgress: (listener) => subscribe<Progress>('plates:estimateProgress', listener)
}

contextBridge.exposeInMainWorld('api', api)
