import { useEffect, useState, type ComponentType } from 'react'
import { useUi } from '../store'
import { Glyph } from '../ui/Glyph'
import { Air } from './Air'
import { Gaze } from './Gaze'
import { Guard } from './Guard'
import { Home } from './Home'
import { Lips } from './Lips'
import { Sees } from './Sees'
import { Settings } from './Settings'
import { Setup } from './Setup'
import { Train } from './Train'

export type Page = 'home' | 'guard' | 'air' | 'gaze' | 'lips' | 'settings' | 'sees' | 'setup' | 'train'
export interface PageProps { go: (p: Page) => void }
const PAGES: Record<Page, ComponentType<PageProps>> = { home: Home, guard: Guard, air: Air, gaze: Gaze, lips: Lips, settings: Settings, sees: Sees, setup: Setup, train: Train }
const SIDE: [Page, string][] = [['home', 'Home'], ['guard', 'Guard'], ['air', 'Air'], ['gaze', 'Gaze'], ['lips', 'Lips'], ['train', 'Training'], ['settings', 'Settings']]

export function Control() {
  const s = useUi()
  const [page, go] = useState<Page>(s.settings.general.setupDone ? 'home' : 'setup')
  useEffect(() => window.iris.on('nav', (to: string) => to in PAGES && go(to as Page)), [])
  if (page === 'setup') return <><div className="cc" style={{ display: 'block' }}><Setup go={go} /></div><div className="bar" style={BAR} /></>
  const Page = PAGES[page]
  return (
    <div className="cc">
      <nav className="side" aria-label="Pages">
        {SIDE.map(([id, name]) => (
          <button key={id} aria-current={page === id || (id === 'settings' && page === 'sees') ? 'page' : undefined} onClick={() => go(id)}>
            <Icon id={id} active={page === id} />{name}
          </button>
        ))}
      </nav>
      <main className="page" key={page}><Page go={go} /></main>
      <div className="bar" />
    </div>
  )
}
const BAR = { position: 'fixed', inset: '0 140px auto 0', height: 40, WebkitAppRegion: 'drag' } as React.CSSProperties

function Icon({ id, active }: { id: Page; active: boolean }) {
  if (id === 'guard' || id === 'air' || id === 'gaze' || id === 'lips') return <Glyph id={id} pitch={1.5} width={22} height={18} off={!active} />
  return (
    <svg width="22" height="18" viewBox="0 0 22 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      {id === 'train' ? <path d="M4 14.500l5-5 3 3 6-7.500M14 5h4v4" /> : id === 'home' ? <path d="M4.5 8.2 11 2.8l6.500 5.400V15.500h-13z" /> : <><path d="M3 5.500h16M3 12.500h16" /><circle cx="8" cy="5.500" r="2" fill="#000" /><circle cx="14" cy="12.500" r="2" fill="#000" /></>}
    </svg>
  )
}
