// Route files keep side-effect imports in the eager bundle. Importing the styles here loads them with Intelligence only.
import './style.css'

export const event = 'Beach, Please! · 10 July 2026 · Simulated data'
export const method =
  'Engagement combines average energy (40%), closing retention (35%) and average stage capacity used (25%).'
export const retention =
  'Retention tracks the opening crowd still present without leaving. Attendance includes later arrivals.'
export const migration =
  'First other stage reached within 15 minutes by people present at the end of the set.'
export const count = (n: number) => n.toLocaleString('en-US')
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

function performance(
  artist: string,
  stage: string,
  hour: number,
  capacity: number,
  attendance: number[],
  energy: number[],
  remaining: number[],
  destinations: Record<string, number>,
) {
  const timeline = attendance.map((people, i) => ({
    minute: i * 10,
    people,
    energy: energy[i],
    retained: remaining[i],
    occupancy: Math.round((100 * people) / capacity),
  }))
  const held = remaining.at(-1)!
  const meanEnergy = average(energy)
  const meanAttendance = average(attendance)
  const score = Math.round(0.4 * meanEnergy + 0.35 * held + (25 * meanAttendance) / capacity)
  const routes = Object.entries(destinations).sort((a, b) => b[1] - a[1])
  const closing = attendance.at(-1)!
  const moved = routes.reduce((sum, [, n]) => sum + n, 0)
  return {
    artist,
    stage,
    time: hour + ':00 – ' + (hour === 23 ? '00' : hour + 1) + ':00',
    capacity,
    timeline,
    held,
    score,
    energy: Math.round(meanEnergy),
    attendance: Math.round(meanAttendance),
    peak: Math.max(...attendance),
    routes,
    closing,
    moved,
  }
}

export const sets = [
  performance(
    'Future',
    'Main Stage',
    18,
    20000,
    [11600, 12600, 14800, 15400, 15200, 14100, 12000],
    [62, 72, 76, 89, 82, 71, 66],
    [100, 96, 92, 87, 81, 76, 70],
    { Horizon: 4600, 'Club East': 1800, Sunrise: 1200 },
  ),
  performance(
    'Tyla',
    'Horizon',
    19,
    8000,
    [5800, 6200, 6830, 7120, 7580, 7410, 7200],
    [81, 87, 93, 89, 98, 95, 91],
    [100, 99, 98, 96, 95, 94, 92],
    { 'Club East': 3240, 'Main Stage': 1620, Sunrise: 540 },
  ),
  performance(
    'Quavo',
    'Club East',
    20,
    6000,
    [4100, 4600, 5180, 5300, 4960, 4550, 3980],
    [70, 79, 85, 91, 73, 69, 64],
    [100, 96, 92, 88, 77, 73, 68],
    { 'Main Stage': 2300, Horizon: 650, Sunrise: 220 },
  ),
  performance(
    'Don Toliver',
    'Main Stage',
    21,
    20000,
    [14600, 15400, 16900, 18400, 18000, 17100, 15700],
    [70, 78, 87, 93, 85, 80, 74],
    [100, 98, 96, 92, 88, 84, 79],
    { Sunrise: 3400, Horizon: 2700, 'Club East': 1400 },
  ),
  performance(
    'Yeat',
    'Sunrise',
    22,
    4500,
    [3200, 3780, 4130, 4260, 3970, 3880, 3450],
    [73, 85, 90, 94, 87, 82, 75],
    [100, 97, 94, 90, 86, 80, 73],
    { 'Main Stage': 2200, Horizon: 380, 'Club East': 210 },
  ),
  performance(
    'Playboi Carti',
    'Main Stage',
    23,
    20000,
    [17600, 18200, 19200, 19800, 19600, 19000, 17800],
    [74, 79, 92, 96, 98, 93, 82],
    [100, 99, 97, 94, 91, 86, 83],
    { Horizon: 3100, 'Club East': 2350, Sunrise: 1430 },
  ),
].sort((a, b) => b.score - a.score)
export type SetReport = (typeof sets)[number]
const leader = sets[0]
const largest = sets.reduce((a, b) => (a.attendance > b.attendance ? a : b))
export const headline =
  leader.artist +
  ' led engagement with ' +
  Math.round((100 * leader.attendance) / largest.attendance) +
  '% of ' +
  largest.artist +
  '’s average crowd.'
export const takeaway =
  leader.artist +
  ' kept ' +
  leader.held +
  '% of the opening crowd. ' +
  count(leader.routes[0][1]) +
  ' people went to ' +
  leader.routes[0][0] +
  ' next. Plan extra staff along that route.'
