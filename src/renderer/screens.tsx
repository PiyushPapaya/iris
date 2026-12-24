import { createRoot } from 'react-dom/client'
import type { ComponentType } from 'react'
import { Blocker } from './blocker/Blocker'
import { Calibration } from './calibration/Calibration'
import { Control } from './control/Control'
import { Dev } from './dev/Dev'
import { Overlay } from './overlay/Overlay'
import { Pill } from './pill/Pill'
import { connect } from './store'
import './styles.css'

const screens: Partial<Record<typeof window.iris.role, ComponentType>> = { pill: Pill, overlay: Overlay, blocker: Blocker, calibration: Calibration, control: Control, dev: Dev }
const Screen = screens[window.iris.role]!
void connect().then(() => createRoot(document.getElementById('root')!).render(<Screen />))
