const { test, expect } = require('@playwright/test');
const people = require('../scripts/demoPeople');

// UC-001 to UC-006 of the specification, in order: later ones use what earlier ones did.
test.describe.configure({ mode: 'serial' });

const [aarav, , karthik] = people.students;
const [hod, , , teacher] = people.faculty;
const newcomer = people.faculty.at(-1);
const PASSWORD = 'Campus-Demo-1';

test.beforeEach(({ page }) => {
  page.problems = [];
  page.on('pageerror', (err) => page.problems.push(err.message));
  page.on('response', (res) => { if (res.status() >= 500) page.problems.push(`${res.status()} ${res.url()}`); });
});
test.afterEach(async ({ page }) => {
  expect(page.problems).toEqual([]);
  // Nothing may be wider than the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

async function login(page, { email }, password = PASSWORD) {
  await page.goto('/');
  await page.getByLabel('Institute email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}
const open = (page, title) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: title, exact: true }).click();
const heading = (page, name) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

test('UC-001: a student logs in and logs out', async ({ page }) => {
  await login(page, aarav, 'wrong-password');
  await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
  await login(page, aarav);
  await heading(page, 'Hello, Aarav Sharma');
  await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
  await page.reload();
  await heading(page, 'Hello, Aarav Sharma');
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByText('You have logged out.')).toBeVisible();
  await page.goto('/#/my-courses');
  await expect(page.getByLabel('Password')).toBeVisible();
});

test('UC-002: a student sees attendance course by course', async ({ page }) => {
  await login(page, karthik);
  await expect(page.getByText(/Your attendance is too low in/)).toBeVisible();
  await open(page, 'My courses');
  await page.getByRole('link', { name: 'CSE202 (A)' }).click();
  await heading(page, 'CSE202 (A) Digital Logic');
  await expect(page.getByText(/\d+(\.\d+)?%/).first()).toBeVisible();
  await page.getByLabel('Target (%)').fill('100');
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByText('You have missed a class, so 100% can no longer be reached.')).toBeVisible();
});

test('UC-003: faculty record a class, mark it and submit it', async ({ page }) => {
  await login(page, teacher);
  await heading(page, 'Take attendance');
  await page.getByRole('button', { name: 'Record a class' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Course').selectOption({ label: 'CSE202 (A) Digital Logic' });
  await dialog.getByLabel('Starts').fill('06:00');
  await dialog.getByLabel('Ends').fill('07:00');
  await dialog.getByRole('button', { name: 'Continue' }).click();
  // The day the tests run may be a holiday or a Sunday.
  const holiday = page.getByRole('button', { name: 'Yes, it was held' });
  const absent = page.getByRole('button', { name: 'All absent' });
  await expect(holiday.or(absent)).toBeVisible();
  if (await holiday.isVisible()) await holiday.click();

  await absent.click();
  await expect(page.getByText('0 present')).toBeVisible();
  await page.getByRole('button', { name: 'All present' }).click();
  await expect(page.getByText('11 present')).toBeVisible();
  const student = page.getByRole('button', { name: /^CSE25001 Aarav Sharma/ });
  await student.click();
  await expect(page.getByText('10 present')).toBeVisible();
  await expect(page.getByText('1 absent')).toBeVisible();
  await page.reload();
  await expect(page.getByText('10 present')).toBeVisible(); // marks survive a reload
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText(/10 of 11 attended\. Submitted by Nandini Krishnamurthy/)).toBeVisible();
});

test('UC-004: a student registers for an open elective of another department', async ({ page }) => {
  await login(page, aarav);
  await open(page, 'Register');
  await page.getByRole('button', { name: 'Register for ECE391' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Register' }).click();
  await expect(page.getByText('You are registered for ECE391.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register for ECE391' })).toHaveCount(0);
  await open(page, 'My courses');
  await expect(page.getByRole('heading', { name: 'ECE391' })).toBeVisible();
});

test('UC-005: a student asks for a correction and faculty approve it', async ({ page, browser, baseURL }, { project }) => {
  await login(page, aarav);
  await open(page, 'My attendance');
  await page.getByRole('button', { name: /^Ask for a correction of CSE202.*06:00$/ }).click();
  await page.getByRole('dialog').getByLabel('Reason').fill('I came in late, just after the roll call.');
  await page.getByRole('dialog').getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Request sent.')).toBeVisible();

  const context = await browser.newContext({ ...project.use, baseURL });
  const faculty = await context.newPage();
  await login(faculty, teacher);
  await faculty.getByRole('link', { name: /Notifications/ }).click();
  await faculty.getByRole('link', { name: /correction/i }).first().click();
  await expect(faculty.getByText('I came in late, just after the roll call.')).toBeVisible();
  await faculty.getByRole('button', { name: 'Approve' }).click();
  await faculty.getByRole('dialog').getByLabel('Note').fill('Confirmed.');
  await faculty.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(faculty.getByText('Request approved.')).toBeVisible();
  await context.close();

  await page.reload();
  await page.getByRole('link', { name: 'Approved' }).first().click();
  await expect(page.getByText('Confirmed.')).toBeVisible();
});

test('UC-006: an HOD sees the department and downloads a report', async ({ page }) => {
  await login(page, hod);
  await heading(page, 'Department');
  await expect(page.getByText('Students below required')).toBeVisible();
  await open(page, 'Reports');
  await page.getByRole('link', { name: 'Below required' }).click();
  await expect(page.getByRole('cell', { name: 'Karthik Subramanian' }).first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  await page.goto('/#/users');
  await expect(page.getByText('You do not have access to this page.')).toBeVisible();
});

test('an administrator adds a department and the audit log shows it', async ({ page }) => {
  await login(page, people.admin);
  await open(page, 'Setup');
  await page.getByRole('button', { name: 'Add department' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').fill('CIV');
  await dialog.getByLabel('Name').fill('Civil Engineering');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Civil Engineering')).toBeVisible();
  await open(page, 'Audit log');
  await expect(page.getByRole('cell', { name: /department created/i }).first()).toBeVisible();
});

test('a temporary password must be changed before anything else', async ({ page }) => {
  await login(page, newcomer);
  await heading(page, 'Choose a new password');
  await page.goto('/#/classes');
  await heading(page, 'Choose a new password');
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill('Browser-Test-2');
  await page.getByLabel('Repeat new password').fill('Browser-Test-2');
  await page.getByRole('button', { name: 'Change password' }).click();
  await heading(page, 'Take attendance');
});
