# TP Redis — API Express, MongoDB & Cache Redis

> **Enseignant :** Abdelaziz DAAIF · **Filière :** GLSID 2 · **Étudiant :** EZ-ZAHERY Ahmed Amine

## Énoncé du TP

Créer une API Express utilisant les endpoints suivants :

- `/seed/products` ajoute tous les produits de `https://dummyjson.com/products` à une base de données MongoDB s'ils n'existent pas.
- `/products` avec les paramètres `limit` et `skip` pour récupérer les produits de la base MongoDB.
- Utiliser **Redis** pour implémenter un cache se basant sur les URLs commençant par `/products`.
- Pour chaque réponse de `/products`, ajouter un champ `cache` qui prendra la valeur `"HIT"` quand la réponse provient du cache et `"MISS"` quand la réponse provient de la base.
- Ajouter aussi un champ `duration` affichant la durée de la requête.
- Packages requis : `express`, `redis`, `mongodb`.
- Dépôt public GitHub contenant un `README.md`.

---

## Architecture du projet

```text
tp-express-mongodb-redis/
├── .env.example            # Variables d'environnement par défaut
├── .gitignore
├── docker-compose.yml      # Services MongoDB 7 et Redis 7
├── package.json            # Dépendances (express, mongodb, redis) et scripts
├── README.md               # Énoncé et documentation
├── server.js               # Point d'entrée (connexion DB/Redis + démarrage HTTP)
├── api-tests.http          # Requêtes prêtes pour l'extension REST Client (VS Code)
├── src/
│   ├── app.js              # Configuration de l'application Express
│   ├── config/
│   │   ├── db.js           # Client MongoDB + index unique sur `id`
│   │   └── redis.js        # Client Redis + gestion de connexion
│   ├── middleware/
│   │   └── cache.js        # Middleware de cache Redis sur les URLs `/products*`
│   └── routes/
│       ├── seed.js         # GET / POST /seed/products (import idempotent)
│       └── products.js     # GET /products (?limit=&skip=) et GET /products/:id
└── tests/
    └── api.test.js         # Suite de tests automatisés (`node:test`)
```

---

## Installation et lancement

### 1. Cloner le dépôt et installer les dépendances

```bash
git clone https://github.com/XaMiNeZH/S3XMLDB-TP-Express-MongoDB-Redis.git
cd S3XMLDB-TP-Express-MongoDB-Redis
npm install
```

### 2. Démarrer MongoDB et Redis

Avec Docker Compose :

```bash
docker compose up -d
```

Ou avec des instances locales MongoDB (`mongodb://localhost:27017`) et Redis (`redis://localhost:6379`).

### 3. Configurer l'environnement (optionnel)

```bash
cp .env.example .env
```

Variables disponibles :

| Variable | Défaut | Description |
|---|---|---|
| `PORT` | `3000` | Port du serveur Express |
| `MONGO_URI` | `mongodb://localhost:27017` | URI de connexion MongoDB |
| `MONGO_DB` | `tp_redis` | Nom de la base de données |
| `REDIS_URL` | `redis://localhost:6379` | URI de connexion Redis |
| `CACHE_TTL` | `60` | Durée de vie du cache en secondes |
| `DUMMYJSON_URL` | `https://dummyjson.com/products?limit=0` | URL source des produits |

### 4. Lancer l'API

```bash
npm start
```

En mode développement (rechargement automatique) :

```bash
npm run dev
```

---

## Endpoints disponibles

### `GET /seed/products` et `POST /seed/products`

Récupère **tous** les produits depuis `https://dummyjson.com/products?limit=0`, puis les insère dans la collection MongoDB `products` uniquement s'ils n'existent pas déjà (`bulkWrite` avec `$setOnInsert` et `upsert: true` appuyé par un index unique sur `id`).

Si de nouveaux produits sont ajoutés, le cache Redis associé aux routes `/products*` est invalidé automatiquement.

**Exemple de réponse (`200 OK`) :**

```json
{
  "message": "Synchronisation des produits terminée",
  "fetched": 194,
  "inserted": 194,
  "skipped": 0,
  "totalInDb": 194
}
```

### `GET /products?limit=10&skip=0`

Retourne les produits paginés depuis MongoDB (ou depuis Redis si l'URL est déjà en cache).

- `limit` : nombre maximum de produits (défaut `30`, entier entre `1` et `500`)
- `skip` : nombre de produits ignorés (défaut `0`, entier `>= 0`)

**Premier appel — `MISS` :**

```json
{
  "cache": "MISS",
  "duration": "14.82 ms",
  "total": 194,
  "skip": 0,
  "limit": 10,
  "count": 10,
  "products": [...]
}
```

**Appels suivants (même URL avant expiration du TTL) — `HIT` :**

```json
{
  "cache": "HIT",
  "duration": "0.71 ms",
  "total": 194,
  "skip": 0,
  "limit": 10,
  "count": 10,
  "products": [...]
}
```

Chaque réponse inclut également l'en-tête HTTP `X-Cache: HIT` ou `X-Cache: MISS`.

### `GET /products/:id`

Retourne un produit unique par son `id` numérique (également mis en cache par Redis puisque son URL commence par `/products`).

### `GET /health`

Vérifie que l'API Express est démarrée.

---

## Tests

### Tests automatisés (sans nécessiter de services externes)

```bash
npm test
```

La suite `tests/api.test.js` utilise `node:test` et `node:assert` pour vérifier :

- `/seed/products` (insertion initiale et idempotence au second appel)
- `/products` (`MISS` puis `HIT`, présence et format du champ `duration`, pagination `limit`/`skip`)
- Validation des paramètres invalides (`400 Bad Request`)
- `GET /products/:id` (`MISS`, `HIT`, `404 Not Found`)
- Invalidation du cache après un nouvel ajout par `/seed/products`
- Comportement dégradé si Redis est indisponible

### Tests manuels avec VS Code REST Client

Ouvrez `api-tests.http` dans VS Code et cliquez sur **Send Request**.
