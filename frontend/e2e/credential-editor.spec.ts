import { randomUUID } from 'node:crypto'
import { expect, test } from './browser-fixture'

test('credential drafts reset on cancel and custom fields survive editing and reloading', async ({ page }) => {
  await page.goto('/vault')
  await page.getByRole('tab', { name: 'Register' }).click()
  await page.getByLabel('Full name').fill('Editor fixture')
  await page.getByLabel('Email', { exact: true }).fill(`editor-${randomUUID()}@fixture.example.test`)
  await page.getByLabel('Password (min. 8 characters)').fill('synthetic-editor-only')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/vault$/)

  const create = page.getByRole('button', { name: 'New credential', exact: true }).first()
  const editor = page.getByRole('dialog', { name: 'New credential' })
  await create.click()
  await expect(editor.getByLabel('Title', { exact: true })).toBeFocused()
  await editor.getByLabel('Title', { exact: true }).fill('Discard this draft')
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).toHaveCount(0)

  await create.click()
  await expect(editor.getByLabel('Title', { exact: true })).toHaveValue('')
  const title = 'Synthetic editor credential'
  await editor.getByLabel('Title', { exact: true }).fill(title)
  await editor.getByRole('button', { name: 'Generate', exact: true }).click()
  const length = page.getByRole('slider', { name: 'Length', exact: true })
  const initialLength = Number(await length.getAttribute('aria-valuenow'))
  await length.press('ArrowRight')
  await expect(length).toHaveAttribute('aria-valuenow', String(initialLength + 1))
  const uppercase = page.getByRole('switch', { name: 'A-Z', exact: true })
  await expect(uppercase).toBeChecked()
  await uppercase.click()
  await expect(uppercase).not.toBeChecked()
  await page.keyboard.press('Escape')
  await editor.getByLabel('Password', { exact: true }).fill('synthetic-item-only')
  // Verify the SHA-512 reference vector in the actual OTP preview.
  await page.clock.setFixedTime(new Date(59_000))
  await editor.getByLabel('OTP code (2FA / TOTP)', { exact: true }).fill(
    'otpauth://totp/Fixture?algorithm=SHA512&digits=8&secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA',
  )
  await expect(editor.getByText('9069 3936', { exact: true })).toBeVisible()
  await page.clock.setFixedTime(new Date())

  for (const label of ['First field', 'Keep this field']) {
    await editor.getByRole('button', { name: 'Aggiungi campo' }).click()
    const addField = page.getByRole('dialog', { name: 'Aggiungi campo' })
    const fieldName = addField.getByRole('textbox')
    await expect(fieldName).toBeFocused()
    await fieldName.fill(label)
    await fieldName.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await expect(addField).toBeVisible()
    await fieldName.press('Enter')
    await expect(addField).toHaveCount(0)
  }
  await editor.getByPlaceholder('Valore', { exact: true }).nth(1).fill('Synthetic field value')
  await editor.getByRole('button', { name: 'Rimuovi campo First field' }).click()
  await expect(editor.getByPlaceholder('Valore', { exact: true })).toHaveValue('Synthetic field value')
  await editor.getByRole('button', { name: 'Save credential' }).click()
  await expect(editor).toHaveCount(0)

  await page.reload()
  await page.getByText(title, { exact: true }).first().click()
  const separator = page.getByRole('separator', { name: 'Resize preview panel' })
  const handle = await separator.boundingBox()
  if (!handle) throw new Error('Resize handle is outside the viewport')
  const x = handle.x + handle.width / 2
  const y = handle.y + handle.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect(page.locator('body')).toHaveCSS('cursor', 'col-resize')
  await page.mouse.move(x - 24, y)
  await page.mouse.up()
  await expect(page.locator('body')).not.toHaveCSS('cursor', 'col-resize')
  await separator.press('Home')
  const minWidth = await separator.getAttribute('aria-valuemin')
  expect(await separator.getAttribute('aria-valuenow')).toBe(minWidth)
  await separator.press('ArrowLeft')
  expect(Number(await separator.getAttribute('aria-valuenow'))).toBeGreaterThan(Number(minWidth))
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Edit credential' })
  await expect(edit.getByLabel('Title', { exact: true })).toHaveValue(title)
  await expect(edit.getByPlaceholder('Etichetta campo')).toHaveValue('Keep this field')
  await expect(edit.getByPlaceholder('Valore', { exact: true })).toHaveValue('Synthetic field value')
})
