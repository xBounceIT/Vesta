import { expect, test } from './browser-fixture'

test('manage a group, vault, CSV import, scoped service account and preferences', async ({ page }) => {
  const email = process.env.ADMIN_EMAILS
  if (!email?.endsWith('@fixture.example.test')) throw new Error('Expected a disposable test administrator')
  await page.goto('/vault')
  await page.getByRole('tab', { name: 'Register' }).click()
  await page.getByLabel('Full name').fill('Workspace fixture')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password (min. 8 characters)').fill('synthetic-workspace-only')
  const register = async () => {
    const response = page.waitForResponse((res) => res.url().endsWith('/api/auth/sign-up/email'))
    await page.getByRole('button', { name: 'Create account' }).click()
    return response
  }
  let registration = await register()
  if (registration.status() === 429) {
    const delay = Number(await registration.headerValue('x-retry-after'))
    expect(delay).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, (delay + 1) * 1000))
    registration = await register()
  }
  expect(registration.ok()).toBe(true)
  await expect(page).toHaveURL(/\/vault$/)

  await page.getByRole('button', { name: 'New group', exact: true }).click()
  const group = page.getByRole('dialog', { name: 'New group' })
  await group.getByLabel('Group name').fill('Synthetic workspace group')
  await group.getByRole('button', { name: 'Create group' }).click()
  await expect(group).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Synthetic workspace group' })).toBeVisible()

  await page.getByRole('button', { name: 'New vault', exact: true }).first().click()
  const vault = page.getByRole('dialog', { name: 'New vault' })
  await vault.getByLabel('Vault name').fill('Synthetic workspace vault')
  await vault.getByRole('button', { name: 'Create vault' }).click()
  await expect(vault).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Synthetic workspace vault' })).toBeVisible()

  await page.getByRole('button', { name: 'Import from other password managers' }).first().click()
  const importer = page.getByRole('dialog', { name: 'Import credentials into vault' })
  await importer.getByRole('button', { name: /Chrome \/ Edge \/ Brave/ }).click()
  await importer.locator('input[type=file]').setInputFiles({
    name: 'fixture.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,url,username,password\nSynthetic import,https://example.test,fixture,synthetic-import-only\n'),
  })
  await expect(importer.getByText('Synthetic import', { exact: true })).toBeVisible()
  await importer.getByRole('button', { name: 'Import 1 credential', exact: true }).click()
  await importer.getByRole('button', { name: 'Close and open vault' }).click()
  await expect(importer).toHaveCount(0)
  await expect(page.getByText('Synthetic import', { exact: true }).first()).toBeVisible()

  await page.getByRole('button', { name: 'Service Account', exact: true }).click()
  await page.getByRole('button', { name: 'New Service Account' }).click()
  const account = page.getByRole('dialog', { name: 'New Service Account' })
  await account.getByLabel('Service Account name').fill('Synthetic scoped reader')
  await account.getByRole('button', { name: /Synthetic workspace vault/ }).click()
  await account.getByRole('button', { name: 'Create Service Account' }).click()
  await expect(account).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Service Account', exact: true }).click()
  await expect(page.getByText('Synthetic scoped reader', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Workspace fixture/ }).click()
  await page.getByRole('menuitem', { name: 'Account settings' }).click()
  const settings = page.getByRole('dialog', { name: 'User Settings, API Keys & MCP Server' })
  await settings.getByRole('tab', { name: 'Preferences' }).click()
  await settings.getByRole('button', { name: /Light Theme/ }).click()
  const preferenceSave = page.waitForResponse((response) =>
    response.url().endsWith('/api/v1/settings') && response.request().method() !== 'GET')
  await settings.getByRole('button', { name: 'Save preferences' }).click()
  expect((await preferenceSave).ok()).toBe(true)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

})
