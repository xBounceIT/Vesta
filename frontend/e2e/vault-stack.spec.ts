import { randomUUID } from 'node:crypto'
import { expect, test } from './browser-fixture'

test('local sessions persist their own credentials through the vault proxy', async ({ page, browser }) => {
  const title = 'Synthetic browser fixture credential'
  const password = randomUUID()
  const credentialPassword = randomUUID()
  const suffix = randomUUID()
  const ownerEmail = `owner-${suffix}@fixture.example.test`

  await page.goto('/vault')
  await expect(page).toHaveURL(/\/login$/)
  const unauthenticated = await page.request.get('/api/v1/vaults')
  expect(unauthenticated.status()).toBe(401)
  expect(unauthenticated.headers()['cache-control']).toBe('no-store')

  await page.getByRole('tab', { name: 'Register', exact: true }).click()
  await page.getByLabel('Full name', { exact: true }).fill('Fixture Owner')
  await page.getByLabel('Email', { exact: true }).fill(ownerEmail)
  await page.getByLabel('Password (min. 8 characters)', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page).toHaveURL(/\/vault$/)

  // Real Better Auth session cookie, frontend HTTP proxy and Rust/PostgreSQL vault.
  const vaults = await page.request.get('/api/v1/vaults')
  expect(vaults.ok()).toBe(true)
  const personal = (await vaults.json()).find((vault: { is_personal: boolean }) => vault.is_personal)
  expect(personal?.id).toBeTruthy()

  const created = await page.request.post('/api/v1/credentials', {
    data: { vault_id: personal.id, title, category: 'login', username: 'synthetic-owner', password: credentialPassword },
  })
  expect(created.status()).toBe(201)
  expect(created.headers()['cache-control']).toBe('no-store')
  const { id } = await created.json()
  expect(id).toBeTruthy()
  const origin = new URL(page.url()).origin
  const signedOut = await page.request.post('/api/auth/sign-out', { headers: { Origin: origin } })
  expect(signedOut.ok()).toBe(true)
  await page.goto('/vault')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email', { exact: true }).fill(ownerEmail)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/vault$/)
  await page.getByText(title, { exact: true }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const editor = page.getByRole('dialog', { name: 'Edit credential' })
  await expect(editor.getByLabel('Password', { exact: true })).toHaveValue(credentialPassword)
  await editor.getByRole('button', { name: 'Cancel' }).click()

  const cleanContext = await browser.newContext({ baseURL: origin })
  try {
    const reader = await cleanContext.request.post('/api/auth/sign-up/email', {
      headers: { Origin: origin },
      data: { name: 'Fixture Reader', email: `reader-${suffix}@fixture.example.test`, password: randomUUID() },
    })
    expect(reader.ok()).toBe(true)
    const readerVaults = await cleanContext.request.get('/api/v1/vaults')
    expect(readerVaults.ok()).toBe(true)
    expect((await readerVaults.json()).map((vault: { id: string }) => vault.id)).not.toContain(personal.id)
    const denied = await cleanContext.request.get(`/api/v1/credentials/${id}`)
    expect(denied.status()).toBe(404)
    expect(denied.headers()['cache-control']).toBe('no-store')
    expect(await denied.text()).not.toContain(credentialPassword)
  } finally {
    await cleanContext.close()
  }
})
