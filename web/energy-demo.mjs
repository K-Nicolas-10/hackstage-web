import { preview } from 'vite'
import qr from 'qrcode'
const ids = [
  '1RyvyyTE3xzB2ZywiAwp0i',
  '3SozjO3Lat463tQICI9LcE',
  '0VRj0yCOv2FXJNP47XQnx5',
  '4Gso3d4CscCijv0lmajZWs',
  '3qiHUAX7zY4Qnjx8TNUzVx',
  '699OTQXzgjhIYAHMy9RyPD',
]
const stages = ['Main Stage', 'Horizon', 'Club East', 'Sunrise']
function data(friend) {
  const night = ['Future', 'Tyla', 'Quavo', 'Don Toliver', 'Yeat', 'Playboi Carti']
    .map((artist, i) => {
      const t = Date.UTC(2026, 6, 10, 15 + i)
      return {
        artist,
        stage: stages[[0, 1, 2, 0, 3, 0][i]],
        minutes: [51, 36, 32, 55, 19, 59][i],
        startsAt: new Date(t),
        endsAt: new Date(t + 3600000),
        spotifyArtistId: ids[i],
      }
    })
    .slice(friend ? 1 : 0)
  const zones = (friend ? [119, 88, 68, 58] : [196, 68, 52, 36]).map((minutes, i) => ({
    name: stages[i],
    minutes,
    kind: 'stage',
  }))
  return {
    festival: 'Beach, Please!',
    totalMinutes: zones.reduce((s, z) => s + z.minutes, 0),
    zones,
    sets: night.filter((s) => s.minutes >= 30),
    night,
    crowd: { percentBehind: friend ? 73 : 96, zone: stages[0] },
  }
}

const server = await preview({
  configFile: false,
  build: { outDir: 'node_modules/.energy-preview' },
  preview: { host: '0.0.0.0', port: 4188, strictPort: true },
  plugins: [
    {
      name: 'sample-energy',
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          const path = req.url.split('?')[0]
          if (path === '/') {
            res.writeHead(302, { Location: '/wrapped/DEMO123456' })
            return res.end()
          }
          if (path === '/hackstage.v1.WrappedService/GetWrapped') {
            let body = ''
            for await (const chunk of req) {
              body += chunk
              if (body.length > 1024) {
                res.statusCode = 413
                return res.end()
              }
            }
            let code
            try {
              code = JSON.parse(body)?.claimCode
            } catch {
              res.statusCode = 400
              return res.end()
            }
            res.setHeader('content-type', 'application/json')
            if (!['DEMO123456', 'FRIEND1234'].includes(code)) {
              res.statusCode = 404
              return res.end(
                JSON.stringify({
                  code: 'not_found',
                  message: 'Demo codes are DEMO123456 and FRIEND1234.',
                }),
              )
            }
            return res.end(JSON.stringify(data(code === 'FRIEND1234')))
          }
          if (/^\/qr\/(DEMO123456|FRIEND1234)$/.test(path)) {
            const url = server.resolvedUrls.network[0] ?? server.resolvedUrls.local[0]
            res.setHeader('content-type', 'image/png')
            return res.end(await qr.toBuffer(url + path.slice(1).replace('qr/', 'wrapped/')))
          }
          next()
        })
      },
    },
  ],
})
server.printUrls()
