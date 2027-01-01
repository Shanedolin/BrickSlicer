/**
 * Fit between printed parts. Bricks hold on by their studs pressing against the
 * tube or pin underneath the next one, so all three are resized together.
 * Neighbouring parts get a little room by pulling the outer walls in.
 */
export interface Fit {
  /** Millimetres added to the diameter of studs, tubes and pins. Positive is tighter. */
  grip: number
  /** Millimetres each outer wall is pulled in, so parts can sit side by side */
  wallGap: number
}

export interface FitProfile extends Fit {
  id: string
  name: string
  /** True once the fit has been chosen from a printed test or by hand */
  calibrated: boolean
}

export interface FitState {
  profiles: FitProfile[]
  activeId: string
}

/** LEGO's own sizes, in millimetres */
export const STUD_DIAMETER = 4.8
export const TUBE_DIAMETER = 6.4
export const PIN_DIAMETER = 3.2

export const NOMINAL_FIT: Fit = { grip: 0, wallGap: 0.1 }

const round = (value: number): number => Math.round(value * 100) / 100
export const clampGrip = (mm: number): number => round(Math.min(0.4, Math.max(-0.5, mm)))
export const clampGap = (mm: number): number => round(Math.min(0.4, Math.max(0, mm)))

/** The stud and tube diameters a fit prints, in millimetres */
export const sizes = ({ grip }: Fit): { stud: number; tube: number } => ({
  stud: round(STUD_DIAMETER + grip),
  tube: round(TUBE_DIAMETER + grip)
})

/** How much each step of the fit test changes the diameters */
export const TEST_STEP = 0.08

/** The fit test's bricks, loosest first. "C" is the untouched control. */
export const TEST_BRICKS = ['L3', 'L2', 'L1', 'C', 'T1', 'T2', 'T3'].map((label, i) => ({
  label,
  fit: { grip: round((i - 3) * TEST_STEP), wallGap: NOMINAL_FIT.wallGap }
}))

export type Problem = 'tooTight' | 'tooLoose' | 'squeezes'

export function nudge(fit: Fit, problem: Problem): Fit {
  const step = TEST_STEP / 2
  return {
    grip: clampGrip(fit.grip + (problem === 'tooTight' ? -step : problem === 'tooLoose' ? step : 0)),
    wallGap: clampGap(fit.wallGap + (problem === 'squeezes' ? 0.05 : 0))
  }
}

export const DEFAULT_PROFILE: FitProfile = {
  id: 'default',
  name: 'Fit Profile 1',
  calibrated: false,
  ...NOMINAL_FIT
}

export const DEFAULT_STATE: FitState = {
  profiles: [DEFAULT_PROFILE],
  activeId: DEFAULT_PROFILE.id
}

/** Profiles saved when only the studs were resized can't be carried over; they start again. */
export function upgradeFit(state: FitState): FitState {
  return {
    ...state,
    profiles: state.profiles.map(({ id, name, calibrated, grip, wallGap }) => {
      const current = typeof grip === 'number'
      return {
        id,
        name,
        calibrated: current && calibrated,
        grip: current ? grip : NOMINAL_FIT.grip,
        wallGap
      }
    })
  }
}

export const activeProfile = (state: FitState): FitProfile =>
  state.profiles.find((profile) => profile.id === state.activeId) ?? state.profiles[0]

export function updateActive(state: FitState, patch: Partial<FitProfile>): FitState {
  const id = activeProfile(state).id
  return {
    ...state,
    profiles: state.profiles.map((profile) => (profile.id === id ? { ...profile, ...patch } : profile))
  }
}

/**
 * The fit to build at another print scale, chosen so the clearances in printed
 * millimetres stay the same after scaling.
 */
export function fitAtScale({ grip, wallGap }: Fit, scale: number): Fit {
  const factor = scale / 100
  return { grip: grip / factor, wallGap: wallGap / factor }
}
