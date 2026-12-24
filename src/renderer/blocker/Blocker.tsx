import { useEffect, useMemo, useState } from 'react'
import type { BlockerView } from '../../shared/state'
import { call, clock } from '../store'
import { DotField, type Figure } from '../ui/DotField'
import { digits, textWidth } from '../ui/shapes'

export function Blocker() {
  const [v, setV] = useState<BlockerView | null>(null)
  const [now, setNow] = useState(Date.now())
  const [size, setSize] = useState([innerWidth, innerHeight] as const)
  useEffect(() => window.iris.on('blocker', setV), [])
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    const fit = () => setSize([innerWidth, innerHeight])
    window.addEventListener('resize', fit)
    return () => {
      clearInterval(t)
      window.removeEventListener('resize', fit)
    }
  }, [])
  const time = v ? clock(v.remaining) : '00:00'
  const cols = textWidth(time) + 1
  // As large as the covered window allows.
  const pitch = Math.max(4, Math.min(22, (size[0] * 0.72) / cols, (size[1] * 0.34) / 8))
  const figure = useMemo<Figure>(() => ({ key: `t:${time}`, points: () => digits(time) }), [time])
  if (!v) return null
  const wait = Math.ceil((v.unlockAt - now) / 1000)
  const small = size[1] < 420
  return (
    <div className="block glass">
      <div>
        <DotField figure={figure} width={Math.ceil(cols * pitch)} height={Math.ceil(pitch * 8)} pitch={pitch} radius={pitch * 0.38} label={`${time} left`} />
        <h2 style={{ marginTop: small ? 16 : 32, fontSize: small ? 17 : 22, lineHeight: small ? '24px' : '30px' }}>{v.goal}</h2>
        <p className="row" style={{ marginTop: 8, gap: 10 }} role="status"><i style={{ width: 6, height: 6, borderRadius: 3, background: 'var(--red)' }} />{v.reason}</p>
        <button className="btn tall main" style={{ marginTop: small ? 16 : 32, minWidth: 148 }} disabled={wait > 0} onClick={() => void call('session.backToWork')}>{wait > 0 ? `Back to work in ${wait}` : 'Back to work'}</button>
        <button className="link" style={{ marginTop: 16 }} onClick={() => void call('session.wrong')}>That was wrong</button>
      </div>
    </div>
  )
}
