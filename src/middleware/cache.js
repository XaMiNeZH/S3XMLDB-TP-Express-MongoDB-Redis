function formatDuration(startNs) {
  const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6
  return `${elapsedMs.toFixed(2)} ms`
}

/**
 * Crée un middleware de cache Redis basé sur les URLs commençant par `/products`.
 * Injecte systématiquement `cache` ("HIT" | "MISS") et `duration` dans les réponses JSON 200.
 */
function createProductsCacheMiddleware(getRedisClient, ttlSeconds = 60) {
  const ttl = Number(ttlSeconds) > 0 ? Number(ttlSeconds) : 60

  return async function productsCacheMiddleware(req, res, next) {
    if (req.method !== 'GET' || !req.originalUrl.startsWith('/products')) {
      return next()
    }

    const startNs = process.hrtime.bigint()
    const cacheKey = req.originalUrl
    const redis = typeof getRedisClient === 'function' ? getRedisClient() : getRedisClient

    if (redis?.isOpen) {
      try {
        const cached = await redis.get(cacheKey)
        if (cached !== null) {
          const payload = JSON.parse(cached)
          res.set('X-Cache', 'HIT')
          return res.status(200).json({
            cache: 'HIT',
            duration: formatDuration(startNs),
            ...payload,
          })
        }
      } catch (err) {
        console.warn('⚠️  Lecture cache Redis ignorée :', err.message)
      }
    }

    const originalJson = res.json.bind(res)
    res.set('X-Cache', 'MISS')

    res.json = (body) => {
      if (
        res.statusCode === 200 &&
        body &&
        typeof body === 'object' &&
        !Array.isArray(body)
      ) {
        const { cache: _ignoredCache, duration: _ignoredDuration, ...cacheablePayload } = body

        if (redis?.isOpen) {
          redis
            .set(cacheKey, JSON.stringify(cacheablePayload), { EX: ttl })
            .catch((err) => {
              console.warn('⚠️  Écriture cache Redis ignorée :', err.message)
            })
        }

        return originalJson({
          cache: 'MISS',
          duration: formatDuration(startNs),
          ...cacheablePayload,
        })
      }

      return originalJson(body)
    }

    return next()
  }
}

module.exports = {
  createProductsCacheMiddleware,
  formatDuration,
}
