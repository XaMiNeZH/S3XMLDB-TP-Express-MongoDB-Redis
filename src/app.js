const express = require('express')
const { createProductsCacheMiddleware } = require('./middleware/cache')
const { createSeedRouter } = require('./routes/seed')
const { createProductsRouter } = require('./routes/products')

function createApp({
  getDb,
  getRedisClient,
  fetchFn,
  dummyJsonUrl,
  cacheTtl = Number(process.env.CACHE_TTL) || 60,
}) {
  const app = express()

  app.use(express.json())

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' })
  })

  app.use('/seed', createSeedRouter({ getDb, getRedisClient, fetchFn, dummyJsonUrl }))

  // Cache Redis appliqué à toutes les requêtes GET dont l'URL commence par /products
  app.use('/products', createProductsCacheMiddleware(getRedisClient, cacheTtl))
  app.use('/products', createProductsRouter({ getDb }))

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route non trouvée' })
  })

  app.use((err, _req, res, _next) => {
    console.error('❌ Erreur serveur :', err)
    res.status(500).json({ error: 'Erreur interne du serveur' })
  })

  return app
}

module.exports = {
  createApp,
}
