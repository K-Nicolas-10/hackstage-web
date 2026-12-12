import { neon } from './recap'

const ink = '#111015'
const paper = '#fff9e9'
const violet = '#b89aff'
const coral = '#ff704e'
const designs = {
  'The front-row loyalist': [neon, 'star', 15],
  'The stage hopper': [violet, 'bolt', 9],
  'The set collector': ['#ffda48', 'disc', 18],
  'The snack scout': ['#ffa449', 'wink', 10],
  'The social one': ['#ff90cc', 'heart', 12],
  'The wanderer': ['#61e4fc', 'cross', 8],
  'The free spirit': [coral, 'flower', 11],
} as const

export function design(name: string) {
  const [color, eyes, points] = designs[name as keyof typeof designs] ?? designs['The free spirit']
  return { color, eyes, points }
}

export function paintMascot(ctx: CanvasRenderingContext2D, name: string) {
  const { color, eyes, points } = design(name)
  ctx.save()
  ctx.translate(300, 300)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  function paint(path: Path2D, fill: string, stroke = ink, width = 6) {
    ctx.fillStyle = fill
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    ctx.fill(path)
    if (width) ctx.stroke(path)
  }
  function oval(
    x: number,
    y: number,
    rx: number,
    ry: number,
    fill: string,
    stroke = ink,
    width = 6,
  ) {
    const p = new Path2D()
    p.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI)
    paint(p, fill, stroke, width)
  }
  function star(
    x: number,
    y: number,
    n: number,
    r: number,
    inner: number,
    fill: string,
    stroke = ink,
    width = 4,
  ) {
    const p = new Path2D()
    for (let i = 0; i < 2 * n; i++) {
      const t = (i * Math.PI) / n
      const size = i % 2 ? inner : r
      p.lineTo(x + Math.sin(t) * size, y - Math.cos(t) * size)
    }
    p.closePath()
    paint(p, fill, stroke, width)
  }
  star(0, 0, points, 287, 183, color === violet ? coral : violet)
  ctx.rotate(-0.23)
  oval(0, 4, 284, 100, 'transparent', paper, 4)
  oval(0, 0, 166, 184, ink, paper, 6)
  oval(0, 0, 150, 163, color)
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    oval(162, 10, 42, 76, ink, paper, 5)
    oval(174, 10, 28, 63, coral)
    oval(186, 10, 12, 43, ink)
    ctx.restore()
  }
  oval(0, 14, 147, 147, ink)
  oval(-4, 6, 144, 144, color)
  ctx.save()
  ctx.clip(new Path2D('M-144 5 A144 144 0 0 0 140 5 Q64 172 -144 5'))
  for (let y = 20; y < 152; y += 8)
    for (let x = -144; x < 144; x += 8) oval(x + (y % 16) / 2, y, y / 45, y / 45, ink, ink, 0)
  ctx.restore()
  for (const x of [-53, 49]) {
    ctx.save()
    ctx.translate(x, -25)
    switch (eyes) {
      case 'star':
        star(0, 0, 5, 45, 19, ink)
        break
      case 'bolt':
        paint(new Path2D('M0 -43H33L5 -8H26L-25 43L-11 7H-32Z'), ink)
        break
      case 'disc':
        oval(0, 0, 36, 36, ink)
        oval(0, 0, 15, 15, paper)
        oval(0, 0, 4, 4, ink)
        break
      case 'heart':
        paint(new Path2D('M0 35 Q-58 -6 -30 -27 Q-13 -39 0 -18 Q18 -41 34 -24 Q53 -4 0 35'), ink)
        break
      case 'flower':
        star(0, 0, 8, 36, 20, ink)
        oval(0, 0, 11, 11, paper)
        break
      case 'cross':
        paint(new Path2D('M-23 -25L23 25 M23 -25L-23 25'), ink, ink, 17)
        break
      case 'wink':
        if (x > 0) paint(new Path2D('M-28 0 Q0 -22 28 0'), 'transparent', ink, 13)
        else oval(0, 0, 14, 33, ink)
    }
    ctx.restore()
  }
  paint(new Path2D('M-93 26 Q-4 74 87 26 C54 125 -59 128 -93 26Z'), ink)
  paint(new Path2D('M-79 37Q-4 75 75 37L60 57Q0 84 -63 57Z'), paper, ink, 2)
  paint(new Path2D('M-27 90Q4 65 34 85Q7 102 -27 90'), coral, ink, 1)
  paint(new Path2D('M-103 37L-84 16M78 16L96 37'), 'transparent', ink, 9)
  paint(new Path2D('M-284 4 C-277 131 277 131 284 4'), 'transparent', paper, 4)
  star(-216, -113, 4, 58, 14, paper)
  star(201, 112, 4, 54, 13, paper)
  star(233, -63, 4, 28, 8, neon)
  oval(-245, 73, 11, 11, coral, ink, 3)
  ctx.restore()
}
