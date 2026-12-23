const { MongoClient } = require('mongodb')

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017'
const MONGO_DB = process.env.MONGO_DB || 'tp_redis'

let client = null
let db = null

async function connectMongo(uri = MONGO_URI, dbName = MONGO_DB) {
  if (db) return db

  client = new MongoClient(uri)
  await client.connect()
  db = client.db(dbName)

  // Garantit l'unicité des produits importés depuis DummyJSON
  await db.collection('products').createIndex({ id: 1 }, { unique: true })
  console.log(`✅ MongoDB connecté (${dbName})`)

  return db
}

function getDb() {
  if (!db) {
    throw new Error('MongoDB n’est pas encore connecté.')
  }
  return db
}

async function closeMongo() {
  if (client) {
    await client.close()
    client = null
    db = null
  }
}

module.exports = {
  connectMongo,
  getDb,
  closeMongo,
}
