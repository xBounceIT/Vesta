import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { localPort } from './test-support.mjs'

const frontend = fileURLToPath(new URL('../', import.meta.url))
const manifest = fileURLToPath(new URL('../../backend/Cargo.toml', import.meta.url))
const args = process.argv.slice(2)
const withBackend = args[0] === '--with-backend'
if (withBackend) args.shift()

const rawUrl = process.env.VESTA_TEST_POSTGRES_URL
if (!rawUrl) throw new Error('Set VESTA_TEST_POSTGRES_URL to a disposable local PostgreSQL server with database creation privileges.')
const adminUrl = new URL(rawUrl)
if (!['postgres:', 'postgresql:'].includes(adminUrl.protocol) || !['127.0.0.1', '[::1]', 'localhost'].includes(adminUrl.hostname)) {
  throw new Error('Only a loopback VESTA_TEST_POSTGRES_URL is allowed.')
}

const suffix = randomBytes(8).toString('hex')
const databases = []
const admin = new pg.Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 5_000 })
await admin.connect()

async function disposableDatabase(kind) {
  const name = `vesta_test_${kind}_${suffix}`
  await admin.query(`CREATE DATABASE ${name}`)
  databases.push(name)
  const url = new URL(adminUrl)
  url.pathname = `/${name}`
  url.search = ''
  url.hash = ''
  return url.href
}

let activeChild
let interrupt
function stop(signal) {
  interrupt = signal
  activeChild?.kill(signal)
}
const sigint = () => stop('SIGINT')
const sigterm = () => stop('SIGTERM')
process.on('SIGINT', sigint)
process.on('SIGTERM', sigterm)

async function run(binary, argv, env) {
  if (interrupt) throw new Error(`Test run interrupted by ${interrupt}`)
  await new Promise((resolve, reject) => {
    const child = spawn(binary, argv, { cwd: frontend, env, stdio: 'inherit' })
    activeChild = child
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      activeChild = undefined
      if (code === 0) resolve()
      else reject(new Error(`${binary} exited with ${signal ?? code}`))
    })
  })
}

try {
  const [frontendPort, initialBackendPort] = await Promise.all([localPort(), localPort()])
  let backendPort = initialBackendPort
  while (backendPort === frontendPort) backendPort = await localPort()

  const database = await disposableDatabase('vault')
  const authDatabase = await disposableDatabase('auth')
  const env = { ...process.env }
  for (const name of Object.keys(env)) {
    if (/^(SSO_OIDC_|GOOGLE_CLIENT_|GITHUB_CLIENT_|MICROSOFT_)/.test(name)) delete env[name]
  }
  Object.assign(env, {
    NODE_ENV: 'production',
    VESTA_DEV_MODE: 'false',
    VESTA_TRUST_PROXY_HEADERS: 'false',
    // Only this generated fixture is an admin in the disposable database.
    ADMIN_EMAILS: `admin-${suffix}@fixture.example.test`,
    DATABASE_URL: database,
    AUTH_DATABASE_URL: authDatabase,
    BETTER_AUTH_URL: `http://127.0.0.1:${frontendPort}`,
    RUST_BACKEND_URL: `http://127.0.0.1:${backendPort}`,
    VESTA_E2E_FRONTEND_PORT: String(frontendPort),
    VESTA_E2E_BACKEND_PORT: String(backendPort),
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    VESTA_AUTH_SECRET: randomBytes(32).toString('hex'),
    VESTA_MASTER_KEY: randomBytes(32).toString('hex'),
  })
  if (withBackend) {
    const testDatabase = await disposableDatabase('rust')
    await run('cargo', ['test', '--locked', '--manifest-path', manifest, '--', '--include-ignored'], {
      ...env, TEST_DATABASE_URL: testDatabase,
    })
  }
  // Build exactly once from the current checkout, including when dist exists.
  await run('pnpm', ['build'], env)
  await run('pnpm', ['exec', 'playwright', 'test', ...args], env)
} finally {
  process.off('SIGINT', sigint)
  process.off('SIGTERM', sigterm)
  try {
    for (const name of databases.reverse()) await admin.query(`DROP DATABASE ${name} WITH (FORCE)`)
  } finally {
    await admin.end()
  }
}
