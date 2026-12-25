import type { Cue, Step } from '../shared/recording'
import type { LipCommand } from '../shared/settings'

export const LEAD_MS = 3000
export const DOT_MS = 900
/** Reading the instruction and pressing the key, for the time estimate. */
const READ_MS = 2500
const DOT_PRESS_MS = 1300

export const GRID: [number, number][] = [0.06, 0.5, 0.94].flatMap((y) => [0.06, 0.5, 0.94].map((x): [number, number] => [x, y]))
const CHECK: [number, number][] = [[0.28, 0.3], [0.74, 0.72], [0.72, 0.26], [0.25, 0.75]]

/** The rates the app itself uses for Air Control, for a session, and for lips. */
const AIR = { face: 5, hands: 30, phone: 0 }
const DAILY = { face: 5, hands: 30, phone: 1.5 }
const SESSION = { face: 15, hands: 15, phone: 1.5 }
const FACE = { face: 30, hands: 0, phone: 0 }

type Draft = Pick<Step, 'id' | 'group' | 'title' | 'how'> & Partial<Step>
const step = (d: Draft): Step => ({ kind: d.cues ? 'cues' : 'hold', label: d.id, cues: [], seconds: 0, needs: null, rates: AIR, extra: '', dots: [], ...d })
const times = (n: number, ms: number, ...c: [label: string, text: string][]): Cue[] => Array.from({ length: n }, (_, i) => ({ label: c[i % c.length]![0], text: c[i % c.length]![1], ms }))

function hands(): Step[] {
  const palm = (id: string, where: string) => step({
    id: `palm-${id}`, group: 'hands', title: `Open palm, ${where}`, how: 'At each sound, raise your open hand, hold it for a moment, then lower it completely. Every second time, tilt it a little.',
    cues: times(6, 2600, ['palm-straight', 'Palm, straight'], ['palm-tilted', 'Palm, tilted']), needs: 'hands', extra: 'gesture'
  })
  const ten = (id: string, title: string, how: string, ms: number, cues: [string, string][], extra: Step['extra'] = '') => step({ id, group: 'hands', title, how: `${how} Once per sound. Keep your hand up in between.`, cues: times(10, ms, ...cues), needs: 'hands', extra })
  const habit = (id: string, title: string, how: string, seconds: number) => step({ id, group: 'hands', title, how, label: 'none', seconds, rates: DAILY, extra: 'phone' })
  return [
    palm('near', 'close to the camera'), palm('usual', 'where you usually sit'), palm('far', 'leaning back'),
    ten('click', 'Click', 'Point with your index finger, then touch it briefly with your thumb.', 1900, [['pinch', 'Click']]),
    ten('right-click', 'Right click', 'Touch thumb and middle finger briefly.', 1900, [['middlePinch', 'Right click']]),
    ten('wheel', 'Quick wheel', 'Touch thumb and little finger briefly.', 1900, [['pinkyPinch', 'Thumb and little finger']]),
    ten('fist', 'Fist', 'Close your hand, then open it again.', 1900, [['fist', 'Fist']], 'gesture'),
    ten('scroll', 'Scroll', 'Hold up index and middle finger, the way that feels natural, and move them.', 2300, [['scroll', 'Scroll up'], ['scroll', 'Scroll down']], 'gesture'),
    ten('swipe-left', 'Swipe left', 'Move your open hand quickly to the left, then bring it back slowly.', 2100, [['swipeLeft', 'Left']]),
    ten('swipe-right', 'Swipe right', 'Move your open hand quickly to the right, then bring it back slowly.', 2100, [['swipeRight', 'Right']]),
    ten('swipe-up', 'Swipe up', 'Move your open hand quickly up, then bring it back slowly.', 2100, [['swipeUp', 'Up']]),
    ten('swipe-down', 'Swipe down', 'Move your open hand quickly down, then bring it back slowly.', 2100, [['swipeDown', 'Down']]),
    ten('zoom', 'Zoom', 'Pinch with both hands, pull them apart, let go.', 2300, [['twoHandZoom', 'Zoom']]),
    habit('typing', 'Typing', 'Type anything into the field, as you usually do. The text is not kept.', 20),
    habit('mouse', 'Mouse', 'Use your mouse or touchpad as usual. Move around and click on this page.', 15),
    habit('face', 'Touching your face', 'Scratch your nose, fix your hair, adjust your glasses.', 12),
    habit('drinking', 'Drinking', 'Take a sip from a cup or a bottle.', 10),
    habit('chin', 'Chin on your hand', 'Rest your chin on your hand and read something on the screen.', 10)
  ]
}

function eyes(displays: NonNullable<Step['display']>[]): Step[] {
  const place = (id: string, title: string, how: string) => step({ id: `look-${id}`, group: 'eyes', title, how: `${how} A sound tells you when it starts and when it is over.`, label: id, seconds: 6, needs: 'face', rates: { face: 20, hands: 0, phone: 1.5 }, extra: 'phone' })
  return [
    ...displays.map((d, i) => step({
      id: `dots-${d.dip.width}x${d.dip.height}-${d.dip.x}-${d.dip.y}`.replaceAll('--', '-m'), group: 'eyes', kind: 'dots', label: 'dots', title: displays.length > 1 ? `Dots on display ${i + 1}` : 'Dots on your display',
      how: 'Look at each dot and press the space bar while you look at it. Keep looking until it moves on. Backspace repeats the last dot.',
      needs: 'face', rates: FACE, display: d, dots: [...GRID, ...CHECK]
    })),
    place('tablet', 'Look at your tablet', 'Let your eyes move over all of it.'),
    place('paper', 'Look at your paper', 'Let your eyes move over the whole sheet.'),
    place('phone-hand', 'Look at the phone in your hand', 'Hold it as you usually do and read something.'),
    place('phone-desk', 'Look at the phone on the desk', 'Put it where it usually lies and look at it.'),
    place('room', 'Look into the room', 'Look around, at the window, the door, the wall.')
  ]
}

function phone(): Step[] {
  const use = (id: string, title: string, how: string) => step({
    id: `phone-${id}`, group: 'phone', title, how, needs: null, rates: SESSION, extra: 'phone',
    cues: [{ label: 'phone', text: 'Use your phone', ms: 6500 }, { label: 'away', text: 'Put it away', ms: 2500 }, { label: 'phone', text: 'Use it again', ms: 6500 }]
  })
  const other = (id: string, title: string, how: string) => step({ id: `other-${id}`, group: 'phone', title, how, label: 'none', seconds: 6, rates: SESSION, extra: 'phone' })
  return [
    use('one', 'Scrolling with one hand', 'Scroll through something with your thumb.'), use('two', 'Scrolling with both hands', 'Hold the phone in both hands and scroll or type.'),
    use('lap', 'Phone in your lap', 'Hold it low, below the edge of the desk.'), use('body', 'Phone close to your body', 'Hold it right in front of your chest.'), use('call', 'A phone call', 'Hold it to your ear.'),
    other('calculator', 'Calculator', 'Type something into a calculator, or skip this.'), other('book', 'Book or notebook', 'Hold it and turn a page.'), other('pen', 'Tablet pen', 'Write with your tablet pen.')
  ]
}

function mouth(commands: Pick<LipCommand, 'id' | 'label'>[]): Step[] {
  const heads = [['straight', 'Head straight'], ['left', 'Head turned a little to the left'], ['right', 'Head turned a little to the right'], ['up', 'Chin a little up'], ['down', 'Chin a little down']] as const
  const trigger = (id: string, title: string, how: string) => step({ id, group: 'mouth', title, how: `${how} Relax in between.`, cues: times(10, 1600, [id, title]), needs: 'face', rates: FACE })
  return [
    ...(commands.length === 0 ? [] : heads.map(([id, title], h) => step({
      id: `lips-${id}`, group: 'mouth', title: `Commands: ${title.toLowerCase()}`, how: 'Mouth the word you see, without a sound. Keep your head in this position and your eyes on the screen.',
      // The order shifts from step to step, so the takes kept aside do not always hit the same word.
      cues: times(10, 2200, ...commands.map((_, i): [string, string] => { const c = commands[(i + h) % commands.length]!; return [c.id, c.label] })), needs: 'face', rates: FACE
    }))),
    step({ id: 'talking', group: 'mouth', title: 'Normal talking', how: 'Say out loud what you did today. The sound is not recorded.', label: 'none', seconds: 15, needs: 'face', rates: FACE }),
    trigger('openMouth', 'Open your mouth', 'Open it wide for a moment.'),
    trigger('browRaise', 'Raise your eyebrows', 'Hold them up for a moment.')
  ]
}

export function buildScript(displays: NonNullable<Step['display']>[], commands: Pick<LipCommand, 'id' | 'label'>[]): Step[] {
  return [...hands(), ...eyes(displays), ...phone(), ...mouth(commands.slice(0, 5))]
}

export const lengthOf = (s: Step): number => s.kind === 'cues' ? s.cues.reduce((n, c) => n + c.ms, 0) : s.seconds * 1000
/** Time a step takes, with reading and the countdown. */
export const estimate = (s: Step): number => READ_MS + (s.kind === 'dots' ? s.dots.length * (DOT_MS + DOT_PRESS_MS) : LEAD_MS + lengthOf(s))
