import { contextBridge, ipcRenderer } from 'electron'
import type { CallArg, CallName, WindowRole } from '../shared/ipc'

const role = (process.argv.find((a) => a.startsWith('--iris-role='))?.slice(12) ?? 'pill') as WindowRole
const channels = ['state', 'live', 'overlay', 'cursor', 'marker', 'blocker', 'vision.rates', 'audio.record', 'model.load', 'model.judge', 'model.whisper', 'nav', 'dev.log', 'view', 'watch', 'sound', 'view.frame'] as const
export type Channel = (typeof channels)[number]

/** The whole surface a page can reach. Arguments are validated again in the main process. */
const api = {
  role,
  call: <K extends CallName>(name: K, ...arg: undefined extends CallArg<K> ? [CallArg<K>?] : [CallArg<K>]): Promise<unknown> => ipcRenderer.invoke('call', name, arg[0]),
  on: (channel: Channel, fn: (data: never) => void): (() => void) => {
    if (!channels.includes(channel)) throw new Error('unknown channel')
    const l = (_e: unknown, data: unknown) => fn(data as never)
    ipcRenderer.on(channel, l)
    return () => void ipcRenderer.off(channel, l)
  }
}
export type IrisApi = typeof api
contextBridge.exposeInMainWorld('iris', api)
