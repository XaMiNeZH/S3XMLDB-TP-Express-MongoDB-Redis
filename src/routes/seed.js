const express = require('express')
const { invalidateByPattern } = require('../config/redis')

const DEFAULT_DUMMYJSON_URL =
  process.env.DUMMYJSON_URL || 'https://dummyjson.com/products?limit=0'

function createSeedRouter({
  getDb,
  getRedisClient,
  fetchFn = fetch,
  dummyJsonUrl = DEFAULT_DUMMYJSON_URL,
}) {
  const router = express.Router()

  async function handleSeedProducts(_req, res, next) {
    try {
      const response = await fetchFn(dummyJsonUrl)
      if (!response.ok) {
        return res.status(502).json({
          error: `Impossible de récupérer les produits depuis DummyJSON (HTTP ${response.status})`,
        })
      }

      const data = await response.json()
      const products = Array.isArray(data?.products) ? data.products : []

      if (products.length === 0) {
        return res.status(502).json({
          error: 'Aucun produit reçu depuis DummyJSON',
        })
      }

      const db = getDb()
      const collection = db.collection('products')

      const operations = products.map((product) => ({
        updateOne: {
          filter: { id: product.id },
          update: { $setOnInsert: product },
          upsert: true,
        },
      }))

      const result = await collection.bulkWrite(operations, { ordered: false })
      const inserted = result.upsertedCount || 0
      const skipped = products.length - inserted
      const totalInDb = await collection.countDocuments()

      // Invalide les anciennes entrées /products en cache si la base a évolué
      let invalidatedKeys = 0
      if (inserted > 0) {
        const redis = typeof getRedisClient === 'function' ? getRedisClient() : getRedisClient
        try {
          invalidatedKeys = await invalidateByPattern(redis, '/products*')
        } catch (err) {
          console.warn('⚠️  Invalidation du cache ignorée :', err.message)
        }
      }

      return res.status(200).json({
        message: 'Synchronisation des produits terminée',
        fetched: products.length,
        inserted,
        skipped,
        totalInDb,
        invalidatedKeys,
      })
    } catch (err) {
      return next(err)
    }
  }

  router.get('/products', handleSeedProducts)
  router.post('/products', handleSeedProducts)

  return router
}

module.exports = {
  createSeedRouter,
}
