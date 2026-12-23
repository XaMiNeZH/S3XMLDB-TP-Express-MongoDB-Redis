const { createClient } = require('redis')

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379'

let redisClient = null

async function connectRedis(url = REDIS_URL) {
  if (redisClient?.isOpen) return redisClient

  redisClient = createClient({ url })
  redisClient.on('error', (err) => {
    console.error('⚠️  Erreur Redis :', err.message)
  })

  await redisClient.connect()
  console.log('✅ Redis connecté')

  return redisClient
}

async function closeRedis() {
  if (redisClient?.isOpen) {
    await redisClient.quit()
  }
  redisClient = null
}

async function invalidateByPattern(client, pattern = '/products*') {
  if (!client || !client.isOpen) return 0

  const keysToDelete = []
  for await (const entry of client.scanIterator({ MATCH: pattern, COUNT: 100 })) {
    if (Array.isArray(entry)) {
      keysToDelete.push(...entry)
    } else if (entry) {
      keysToDelete.push(entry)
    }
  }

  if (keysToDelete.length > 0) {
    await client.del(keysToDelete)
  }

  return keysToDelete.length
}

module.exports = {
  connectRedis,
  closeRedis,
  invalidateByPattern,
}
