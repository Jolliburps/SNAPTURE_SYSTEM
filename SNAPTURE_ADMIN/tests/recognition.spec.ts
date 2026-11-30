import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

const credentials = JSON.parse(readFileSync('.local/e2e-credentials.json', 'utf8'))

test('preserves historical events and recognition in Community Events', async ({ page, request }) => {
  await page.goto('/login')
  await page.getByLabel('Email address').fill(credentials.owner)
  await page.getByLabel('Password', { exact: false }).first().fill(credentials.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('link', { name: 'Community', exact: true }).click()
  const csrf = (await (await page.request.get('/api/cesd/csrf/')).json()).csrf
  // Create a historical record in the isolated test database via the legacy API.
  const legacyEvent = await page.request.post('/api/cesd/events/', { headers: { 'X-CSRFToken': csrf }, form: {
    title: 'Bacoor Upcycling Exhibit', event_date: '2025-06-16', event_time: '10:30',
    location: 'Bacoor City Hall', description: 'Showcase finished upcycling projects.',
    participation_instructions: 'Bring a finished project.', status: 'Published',
  } })
  expect(legacyEvent.ok()).toBeTruthy()
  const events = (await (await request.get('/api/cesd-events/')).json()).past
  const event = events.find((event: { title: string }) => event.title === 'Bacoor Upcycling Exhibit')
  expect(event.participation_instructions).toBe('Bring a finished project.')
  expect(event.rewarded_count).toBe(0)

  await expect(page.getByRole('link', { name: 'Rewarded Projects', exact: true })).toHaveCount(0)
  const saved = await page.request.post('/api/cesd/recognitions/', { headers: { 'X-CSRFToken': csrf }, multipart: {
    event: String(event.id), creator: 'Resident maker', title: 'Reuse planter', recognition_date: '2025-06-16',
    description: 'Recognized by CESD for creative reuse.', status: 'Published',
    attachment: { name: 'finished.png', mimeType: 'image/png', buffer: readFileSync('.local/upload-fixtures/sample.png') },
  } })
  expect(saved.ok()).toBeTruthy()
  await page.getByRole('link', { name: 'Events', exact: true }).click()
  await page.getByLabel('Search events').fill('Bacoor Upcycling Exhibit')
  await page.getByRole('link', { name: 'View event' }).click()
  await page.getByRole('link', { name: 'Winners & Rewards', exact: true }).click()
  await expect(page.getByText('Resident maker · Reuse planter')).toBeVisible()
  await expect(page.getByText('Recognized by CESD for creative reuse.')).toBeVisible()
  const response = await request.get(`/api/rewarded-projects/${event.id}/`)
  expect(response.ok()).toBeTruthy()
  expect((await response.json()).projects).toMatchObject([{ title: 'Reuse planter', creator: 'Resident maker', event_id: event.id }])
})
