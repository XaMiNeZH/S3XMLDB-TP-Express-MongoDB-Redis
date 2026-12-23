const { connectMongo, getDb, closeMongo } = require('./src/config/db')
const { connectRedis, closeRedis } = require('./src/config/redis')
const { createApp } = require('./src/app')

const PORT = Number(process.env.PORT) || 3000

async function start() {
  const [, redisClient] = await Promise.all([connectMongo(), connectRedis()])

  const app = createApp({
    getDb,
    getRedisClient: () => redisClient,
  })

  const server = app.listen(PORT, () => {
    console.log(`✅ Serveur Express démarré sur http://localhost:${PORT}`)
    console.log('Routes disponibles :')
    console.log('  GET / POST  /seed/products')
    console.log('  GET         /products?limit=10&skip=0')
    console.log('  GET         /products/:id')
    console.log('  GET         /health')
  })

  async function shutdown(signal) {
    console.log(`\nArrêt propre (${signal})…`)
    server.close(async () => {
      await Promise.allSettled([closeRedis(), closeMongo()])
      process.exit(0)
    })
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

start().catch((err) => {
  console.error('❌ Impossible de démarrer le serveur :', err.message)
  process.exit(1)
})
