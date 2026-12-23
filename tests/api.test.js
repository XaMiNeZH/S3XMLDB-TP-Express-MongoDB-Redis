const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { createApp } = require('../src/app')

function createMockDb() {
  const store = new Map()

  const collection = {
    async bulkWrite(operations) {
      let upsertedCount = 0
      for (const op of operations) {
        const { filter, update } = op.updateOne
        if (!store.has(filter.id)) {
          store.set(filter.id, { ...update.$setOnInsert })
          upsertedCount += 1
        }
      }
      return { upsertedCount }
    },
    async countDocuments() {
      return store.size
    },
    find() {
      const state = { skip: 0, limit: store.size }
      const cursor = {
        sort() {
          return cursor
        },
        skip(n) {
          state.skip = n
          return cursor
        },
        limit(n) {
          state.limit = n
          return cursor
        },
        async toArray() {
          const all = Array.from(store.values()).sort((a, b) => a.id - b.id)
          return all.slice(state.skip, state.skip + state.limit)
        },
      }
      return cursor
    },
    async findOne(filter) {
      return store.get(filter.id) || null
    },
  }

  return {
    store,
    db: {
      collection(name) {
        assert.equal(name, 'products')
        return collection
      },
    },
  }
}

function createMockRedis({ fail = false } = {}) {
  const cache = new Map()
  return {
    cache,
    isOpen: !fail,
    async get(key) {
      if (fail) throw new Error('Redis down')
      return cache.has(key) ? cache.get(key) : null
    },
    async set(key, value) {
      if (fail) throw new Error('Redis down')
      cache.set(key, value)
      return 'OK'
    },
    async *scanIterator({ MATCH }) {
      const prefix = MATCH.replace(/\*$/, '')
      const matched = Array.from(cache.keys()).filter((k) => k.startsWith(prefix))
      if (matched.length > 0) yield matched
    },
    async del(keys) {
      let deleted = 0
      for (const k of keys) {
        if (cache.delete(k)) deleted += 1
      }
      return deleted
    },
  }
}

const SAMPLE_PRODUCTS = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  title: `Produit ${i + 1}`,
  price: (i + 1) * 10,
}))

describe('API Express + MongoDB + Redis', () => {
  let server
  let baseUrl
  let mockDb
  let mockRedis
  let fetchedProducts

  async function startTestServer({ redisFail = false } = {}) {
    mockDb = createMockDb()
    mockRedis = createMockRedis({ fail: redisFail })
    fetchedProducts = SAMPLE_PRODUCTS.slice()

    const app = createApp({
      getDb: () => mockDb.db,
      getRedisClient: () => mockRedis,
      cacheTtl: 60,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        async json() {
          return { products: fetchedProducts }
        },
      }),
    })

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address()
        baseUrl = `http://127.0.0.1:${port}`
        resolve()
      })
    })
  }

  beforeEach(async () => {
    await startTestServer()
  })

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve))
      server = null
    }
  })

  it('GET /health renvoie status ok', async () => {
    const res = await fetch(`${baseUrl}/health`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { status: 'ok' })
  })

  it('/seed/products est idempotent et insère uniquement les produits absents', async () => {
    let res = await fetch(`${baseUrl}/seed/products`, { method: 'POST' })
    assert.equal(res.status, 200)
    let body = await res.json()
    assert.equal(body.fetched, 12)
    assert.equal(body.inserted, 12)
    assert.equal(body.skipped, 0)
    assert.equal(body.totalInDb, 12)

    // Deuxième appel : aucun doublon créé
    res = await fetch(`${baseUrl}/seed/products`)
    assert.equal(res.status, 200)
    body = await res.json()
    assert.equal(body.inserted, 0)
    assert.equal(body.skipped, 12)
    assert.equal(body.totalInDb, 12)
  })

  it('/products renvoie MISS puis HIT avec cache et duration, et respecte limit/skip', async () => {
    await fetch(`${baseUrl}/seed/products`, { method: 'POST' })

    // 1er appel -> MISS
    const res1 = await fetch(`${baseUrl}/products?limit=5&skip=2`)
    assert.equal(res1.status, 200)
    assert.equal(res1.headers.get('x-cache'), 'MISS')
    const body1 = await res1.json()
    assert.equal(body1.cache, 'MISS')
    assert.match(body1.duration, /^\d+\.\d{2} ms$/)
    assert.equal(body1.total, 12)
    assert.equal(body1.skip, 2)
    assert.equal(body1.limit, 5)
    assert.equal(body1.count, 5)
    assert.deepEqual(
      body1.products.map((p) => p.id),
      [3, 4, 5, 6, 7],
    )

    // 2e appel (même URL) -> HIT
    const res2 = await fetch(`${baseUrl}/products?limit=5&skip=2`)
    assert.equal(res2.status, 200)
    assert.equal(res2.headers.get('x-cache'), 'HIT')
    const body2 = await res2.json()
    assert.equal(body2.cache, 'HIT')
    assert.match(body2.duration, /^\d+\.\d{2} ms$/)
    assert.deepEqual(body2.products, body1.products)

    // URL différente -> MISS
    const res3 = await fetch(`${baseUrl}/products?limit=3&skip=0`)
    const body3 = await res3.json()
    assert.equal(body3.cache, 'MISS')
    assert.deepEqual(
      body3.products.map((p) => p.id),
      [1, 2, 3],
    )
  })

  it('invalide le cache /products* quand /seed/products insère de nouveaux produits', async () => {
    await fetch(`${baseUrl}/seed/products`, { method: 'POST' })
    await fetch(`${baseUrl}/products?limit=20&skip=0`)
    assert.equal(mockRedis.cache.size, 1)

    fetchedProducts = [...SAMPLE_PRODUCTS, { id: 13, title: 'Produit 13', price: 130 }]
    const seedRes = await fetch(`${baseUrl}/seed/products`, { method: 'POST' })
    const seedBody = await seedRes.json()
    assert.equal(seedBody.inserted, 1)
    assert.equal(seedBody.invalidatedKeys, 1)

    const prodRes = await fetch(`${baseUrl}/products?limit=20&skip=0`)
    const prodBody = await prodRes.json()
    assert.equal(prodBody.cache, 'MISS')
    assert.equal(prodBody.total, 13)
  })

  it('valide limit, skip et :id', async () => {
    await fetch(`${baseUrl}/seed/products`, { method: 'POST' })

    let res = await fetch(`${baseUrl}/products?limit=abc`)
    assert.equal(res.status, 400)

    res = await fetch(`${baseUrl}/products?limit=0`)
    assert.equal(res.status, 400)

    res = await fetch(`${baseUrl}/products?skip=-5`)
    assert.equal(res.status, 400)

    res = await fetch(`${baseUrl}/products/abc`)
    assert.equal(res.status, 400)

    res = await fetch(`${baseUrl}/products/999`)
    assert.equal(res.status, 404)

    res = await fetch(`${baseUrl}/products/1`)
    assert.equal(res.status, 200)
    assert.equal((await res.json()).cache, 'MISS')

    res = await fetch(`${baseUrl}/products/1`)
    assert.equal(res.status, 200)
    assert.equal((await res.json()).cache, 'HIT')
  })

  it('fonctionne en mode dégradé (MISS) si Redis est indisponible', async () => {
    await new Promise((resolve) => server.close(resolve))
    await startTestServer({ redisFail: true })

    await fetch(`${baseUrl}/seed/products`, { method: 'POST' })
    const res = await fetch(`${baseUrl}/products?limit=2&skip=0`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.cache, 'MISS')
    assert.equal(body.count, 2)
  })
})
