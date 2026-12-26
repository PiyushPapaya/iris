import type { RoomMap as Map } from '../../shared/recording'

const W = 320
const H = 170
/** The near part is drawn larger: 60 cm to the display and four metres to the wall have to fit. */
const near = (cm: number) => Math.sign(cm) * Math.sqrt(Math.abs(cm)) * 7
const ME = { x: W / 2, y: H - 26 }

/** Me, displays, places and things from above. A place without a known distance sits at the edge with a dashed line. */
export function RoomMap({ m }: { m: Map }) {
  const at = (x: number, z: number) => {
    const [dx, dz] = [x - m.me[0], z - m.me[1]]
    const r = Math.hypot(dx, dz) || 1
    const k = near(r) / r
    return { x: ME.x + dx * k, y: ME.y - dz * k }
  }
  const along = (way: readonly number[], far: number) => { const l = Math.hypot(way[0]!, way[1]!) || 1; return at(m.me[0] + (way[0]! / l) * far, m.me[1] + (way[1]! / l) * far) }
  const turn = (way: readonly number[], deg: number) => { const a = (deg * Math.PI) / 180; return [way[0]! * Math.cos(a) - way[1]! * Math.sin(a), way[0]! * Math.sin(a) + way[1]! * Math.cos(a)] }
  const s = m.sight
  const [a, b] = s ? [along(turn(s.way, -s.error), 330), along(turn(s.way, s.error), 330)] : []
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your room from above" style={{ width: '100%', height: H, flexShrink: 0, marginTop: 4, overflow: 'hidden', font: '11px inherit' }}>
      {a && b && <path d={`M${ME.x} ${ME.y}L${a.x} ${a.y}L${b.x} ${b.y}Z`} fill="rgba(255,255,255,0.16)" />}
      {m.displays.map(([l, r], i) => { const [p, q] = [at(l, 0), at(r, 0)]; return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#fff" strokeWidth={3} strokeLinecap="round" /> })}
      {m.places.map((p, i) => { const q = along(p.way, p.far ?? 330); return <g key={i} fill={p.on ? '#fff' : 'var(--dim)'} stroke={p.on ? '#fff' : 'var(--dim)'}>
        {p.far === null && <line x1={ME.x} y1={ME.y} x2={q.x} y2={q.y} strokeDasharray="2 5" opacity={0.5} />}
        <circle cx={q.x} cy={q.y} r={4} /><text x={Math.max(30, Math.min(W - 30, q.x))} y={Math.max(12, q.y - 9)} textAnchor="middle" stroke="none">{p.name}</text></g> })}
      {m.things.map((t, i) => { const q = at(t.at[0], t.at[1]); return <g key={i} fill="#fff"><rect x={q.x - 3} y={q.y - 5} width={6} height={10} rx={1.5} /><text x={q.x + 8} y={q.y + 4}>{t.name}</text></g> })}
      <circle cx={ME.x} cy={ME.y} r={7} fill={m.seen ? '#fff' : 'none'} stroke="#fff" />
      <text x={ME.x} y={ME.y + 20} textAnchor="middle" fill="var(--dim)">You</text>
    </svg>
  )
}
