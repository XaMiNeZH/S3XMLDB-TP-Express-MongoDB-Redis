const express = require('express')

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 500
const DEFAULT_SKIP = 0

function parseNonNegativeInt(raw, fallback) {
  if (raw === undefined || raw === '') return { value: fallback }
  if (!/^\d+$/.test(String(raw))) return { error: 'Paramètre invalide' }
  return { value: Number(raw) }
}

function createProductsRouter({ getDb }) {
  const router = express.Router()

  // GET /products?limit=10&skip=0
  router.get('/', async (req, res, next) => {
    try {
      const limitParsed = parseNonNegativeInt(req.query.limit, DEFAULT_LIMIT)
      const skipParsed = parseNonNegativeInt(req.query.skip, DEFAULT_SKIP)

      if (limitParsed.error || limitParsed.value < 1 || limitParsed.value > MAX_LIMIT) {
        return res.status(400).json({
          error: `Le paramètre "limit" doit être un entier compris entre 1 et ${MAX_LIMIT}`,
        })
      }

      if (skipParsed.error || skipParsed.value < 0) {
        return res.status(400).json({
          error: 'Le paramètre "skip" doit être un entier supérieur ou égal à 0',
        })
      }

      const limit = limitParsed.value
      const skip = skipParsed.value

      const collection = getDb().collection('products')
      const [total, products] = await Promise.all([
        collection.countDocuments(),
        collection
          .find({}, { projection: { _id: 0 } })
          .sort({ id: 1 })
          .skip(skip)
          .limit(limit)
          .toArray(),
      ])

      return res.status(200).json({
        total,
        skip,
        limit,
        count: products.length,
        products,
      })
    } catch (err) {
      return next(err)
    }
  })

  // GET /products/:id
  router.get('/:id', async (req, res, next) => {
    try {
      if (!/^\d+$/.test(req.params.id)) {
        return res.status(400).json({ error: 'ID produit invalide' })
      }

      const id = Number(req.params.id)
      const product = await getDb()
        .collection('products')
        .findOne({ id }, { projection: { _id: 0 } })

      if (!product) {
        return res.status(404).json({ error: 'Produit non trouvé' })
      }

      return res.status(200).json({ product })
    } catch (err) {
      return next(err)
    }
  })

  return router
}

module.exports = {
  createProductsRouter,
}
