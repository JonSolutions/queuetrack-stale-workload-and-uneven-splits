const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const FIXTURE_PATH = '/logs/verifier/fixture.json';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

async function snap(page, name) {
  try {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(ARTIFACTS, name), fullPage: true });
    }
  } catch (e) {
    void e;
  }
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function readFixture() {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

function recordNetwork(page) {
  const events = [];
  page.on('response', (resp) => {
    events.push({ method: resp.request().method(), url: resp.url(), status: resp.status() });
  });
  return events;
}

test('[F2P][D1] an equal split always adds up to the full effort points, point for point', async ({ request }) => {
  const fixture = readFixture();
  const [alice, bob, carol] = fixture.people;

  const amount = 10;

  const workloadBeforeResp = await request.get(`${BACKEND}/api/workload`);
  const workloadBefore = await workloadBeforeResp.json();
  const totalBefore = workloadBefore.reduce((sum, w) => sum + w.credited_points, 0);

  const resp = await request.post(`${BACKEND}/api/tickets`, {
    data: {
      title: 'Login bug (D1 check)',
      effort_points: amount,
      opened_by: alice.id,
      resolver_ids: [alice.id, bob.id, carol.id]
    }
  });
  expect(resp.ok(), 'creating the ticket should succeed').toBeTruthy();
  const ticket = await resp.json();
  writeJson('d1_ticket.json', ticket);

  const shareSum = (ticket.shares || []).reduce((sum, s) => sum + s.share_points, 0);
  expect(shareSum, 'the split shares must add up to the full effort points on the ticket').toBe(amount);

  const workloadAfterResp = await request.get(`${BACKEND}/api/workload`);
  const workloadAfter = await workloadAfterResp.json();
  const totalAfter = workloadAfter.reduce((sum, w) => sum + w.credited_points, 0);

  expect(totalAfter - totalBefore, 'opening a ticket must credit exactly as many points as it carries').toBe(amount);
});

test('[F2P][D1] a two-resolver split of an odd number of points still adds up exactly', async ({ request }) => {
  const fixture = readFixture();
  const [alice, , carol] = fixture.people;

  const amount = 7;

  const workloadBeforeResp = await request.get(`${BACKEND}/api/workload`);
  const workloadBefore = await workloadBeforeResp.json();
  const totalBefore = workloadBefore.reduce((sum, w) => sum + w.credited_points, 0);

  const resp = await request.post(`${BACKEND}/api/tickets`, {
    data: {
      title: 'Quick fix (D1 edge case)',
      effort_points: amount,
      opened_by: carol.id,
      resolver_ids: [carol.id, alice.id]
    }
  });
  expect(resp.ok(), 'creating the ticket should succeed').toBeTruthy();
  const ticket = await resp.json();
  writeJson('d1b_ticket.json', ticket);

  const shareSum = (ticket.shares || []).reduce((sum, s) => sum + s.share_points, 0);
  expect(shareSum, 'a two-resolver split must still add up to the full effort points, even for an odd amount').toBe(
    amount
  );

  const workloadAfterResp = await request.get(`${BACKEND}/api/workload`);
  const workloadAfter = await workloadAfterResp.json();
  const totalAfter = workloadAfter.reduce((sum, w) => sum + w.credited_points, 0);

  expect(totalAfter - totalBefore, 'opening a ticket must credit exactly as many points as it carries').toBe(amount);
});

test('[F2P][D2] disputing credit moves that agent\'s workload down by exactly the disputed amount', async ({
  request
}) => {
  const fixture = readFixture();
  const [alice] = fixture.people;

  const beforeResp = await request.get(`${BACKEND}/api/workload`);
  const before = await beforeResp.json();
  const beforeMap = Object.fromEntries(before.map((w) => [w.agent_id, w.credited_points]));

  const amount = 15;

  const resp = await request.post(`${BACKEND}/api/disputes`, {
    data: { agent_id: alice.id, points: amount }
  });
  expect(resp.ok(), 'creating the dispute should succeed').toBeTruthy();
  writeJson('d2_dispute.json', await resp.json());

  const afterResp = await request.get(`${BACKEND}/api/workload`);
  const after = await afterResp.json();
  const afterMap = Object.fromEntries(after.map((w) => [w.agent_id, w.credited_points]));

  expect(
    afterMap[alice.id],
    'disputing credit should revoke it -- the agent\'s workload must go down by exactly the disputed amount'
  ).toBe(beforeMap[alice.id] - amount);
});

test('[F2P][D2] disputing a different amount for a different agent still moves their workload down, not up', async ({
  request
}) => {
  const fixture = readFixture();
  const [, bob] = fixture.people;

  const beforeResp = await request.get(`${BACKEND}/api/workload`);
  const before = await beforeResp.json();
  const beforeMap = Object.fromEntries(before.map((w) => [w.agent_id, w.credited_points]));

  const amount = 8;

  const resp = await request.post(`${BACKEND}/api/disputes`, {
    data: { agent_id: bob.id, points: amount }
  });
  expect(resp.ok(), 'creating the dispute should succeed').toBeTruthy();
  writeJson('d2b_dispute.json', await resp.json());

  const afterResp = await request.get(`${BACKEND}/api/workload`);
  const after = await afterResp.json();
  const afterMap = Object.fromEntries(after.map((w) => [w.agent_id, w.credited_points]));

  expect(
    afterMap[bob.id],
    'disputing credit must always decrease that agent\'s own workload, regardless of who they are or how much is disputed'
  ).toBe(beforeMap[bob.id] - amount);
});

test('[F2P][D3] opening a ticket updates the workload panel without a page reload', async ({ page }) => {
  const network = recordNetwork(page);
  try {
    await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });

    const fixture = readFixture();
    const [alice, bob] = fixture.people;

    const aliceRow = page.getByTestId(`balance-${alice.id}`);
    await expect(aliceRow, 'the workload panel should render for the seeded agents').toBeVisible();
    const beforeText = await aliceRow.innerText();

    await page.getByTestId('entry-description-input').fill('Investigate outage (D3 check)');
    await page.getByTestId('entry-points-input').fill('9');
    await page.getByTestId('entry-given-by-select').selectOption(String(alice.id));
    await page.getByTestId(`recipient-${alice.id}`).check();
    await page.getByTestId(`recipient-${bob.id}`).check();
    await page.getByTestId('add-entry-form').locator('button[type="submit"]').click();

    await expect(
      aliceRow,
      'the workload panel must update immediately after opening a ticket, without needing a page reload'
    ).not.toHaveText(beforeText, { timeout: 8000, useInnerText: true });
  } finally {
    await snap(page, 'd3_final_page.png');
    writeJson('d3_network.json', network);
  }
});

test('[F2P][D3] opening a ticket updates every resolver\'s workload row, not just the opener\'s', async ({ page }) => {
  const network = recordNetwork(page);
  try {
    await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });

    const fixture = readFixture();
    const [, bob, carol] = fixture.people;

    const carolRow = page.getByTestId(`balance-${carol.id}`);
    await expect(carolRow, 'the workload panel should render for the seeded agents').toBeVisible();
    const beforeText = await carolRow.innerText();

    await page.getByTestId('entry-description-input').fill('Escalation review (D3 edge case)');
    await page.getByTestId('entry-points-input').fill('12');
    await page.getByTestId('entry-given-by-select').selectOption(String(bob.id));
    await page.getByTestId(`recipient-${bob.id}`).check();
    await page.getByTestId(`recipient-${carol.id}`).check();
    await page.getByTestId('add-entry-form').locator('button[type="submit"]').click();

    await expect(
      carolRow,
      'every resolver\'s workload row must update after a ticket is opened, not only the opener\'s'
    ).not.toHaveText(beforeText, { timeout: 8000, useInnerText: true });
  } finally {
    await snap(page, 'd3b_final_page.png');
    writeJson('d3b_network.json', network);
  }
});

test('[F2P][D4] closing a ticket removes it and exactly reverses its effect on workload', async ({ request }) => {
  const fixture = readFixture();
  const [alice, bob] = fixture.people;

  const createResp = await request.post(`${BACKEND}/api/tickets`, {
    data: {
      title: 'Duplicate report (D4 check)',
      effort_points: 4,
      opened_by: alice.id,
      resolver_ids: [alice.id, bob.id]
    }
  });
  expect(createResp.ok(), 'creating the ticket should succeed').toBeTruthy();
  const created = await createResp.json();
  writeJson('d4_created_ticket.json', created);

  const workloadBeforeDelete = await (await request.get(`${BACKEND}/api/workload`)).json();
  const beforeMap = Object.fromEntries(workloadBeforeDelete.map((w) => [w.agent_id, w.credited_points]));

  const deleteResp = await request.delete(`${BACKEND}/api/tickets/${created.id}`);
  expect(deleteResp.ok(), 'closing a ticket that exists should succeed, not fail').toBeTruthy();

  const ticketsAfter = await (await request.get(`${BACKEND}/api/tickets`)).json();
  expect(ticketsAfter.some((t) => t.id === created.id), 'a closed ticket must no longer appear in the queue').toBe(false);

  const workloadAfterDelete = await (await request.get(`${BACKEND}/api/workload`)).json();
  const afterMap = Object.fromEntries(workloadAfterDelete.map((w) => [w.agent_id, w.credited_points]));

  expect(afterMap[alice.id], 'closing a ticket must exactly reverse its effect on each resolver\'s workload').toBe(
    beforeMap[alice.id] - 2
  );
  expect(afterMap[bob.id], 'closing a ticket must exactly reverse its effect on each resolver\'s workload').toBe(
    beforeMap[bob.id] - 2
  );
});

test('[F2P][D5] rapidly double-clicking "Open ticket" only creates the ticket once', async ({ page, request }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const fixture = readFixture();
  const [alice, bob] = fixture.people;

  const uniqueTitle = uniqueId('double-submit');
  await page.getByTestId('entry-description-input').fill(uniqueTitle);
  await page.getByTestId('entry-points-input').fill('6');
  await page.getByTestId('entry-given-by-select').selectOption(String(alice.id));
  await page.getByTestId(`recipient-${alice.id}`).check();
  await page.getByTestId(`recipient-${bob.id}`).check();

  const submitButton = page.getByTestId('add-entry-form').locator('button[type="submit"]');
  await expect(submitButton).toBeEnabled();

  // Dispatch two submit clicks back-to-back inside the page's own JS turn,
  // before either handler has had a chance to await anything. Two separate
  // locator.click() calls can get serialized by Playwright's own
  // actionability waiting and land on an already-cleared form after the
  // first submission succeeds, which would pass vacuously either way.
  await page.evaluate(() => {
    const button = document.querySelector('[data-testid="add-entry-form"] button[type="submit"]');
    button.click();
    button.click();
  });

  await page.waitForTimeout(1500);

  const afterTickets = await (await request.get(`${BACKEND}/api/tickets`)).json();
  const matching = afterTickets.filter((t) => t.title === uniqueTitle);
  writeJson('d5_matching_tickets.json', matching);

  expect(matching.length, 'a rapid double-click on "Open ticket" must not create the same ticket twice').toBe(1);
});

test('[F2P][D6] a custom-weighted split hands rounding points to the largest remaining fraction, not just list order', async ({
  request
}) => {
  const fixture = readFixture();
  const [alice, bob, carol] = fixture.people;

  // Total weight is 7 (1 + 3 + 3). Raw proportional shares: carol
  // 100*1/7 ~= 14.29, alice and bob 100*3/7 ~= 42.86 each. Flooring gives
  // 14 + 42 + 42 = 98, leaving 2 points to hand out. The correct (largest
  // remainder / Hamilton apportionment) method gives those 2 points to
  // whoever's raw share had the biggest leftover fraction -- alice and
  // bob (~0.86 each) -- not carol (~0.29), regardless of what order the
  // resolvers were listed in. Carol is deliberately listed first here so
  // that an implementation which just hands the remainder to the first N
  // resolvers in list order gives the wrong agent an extra point.
  const resp = await request.post(`${BACKEND}/api/tickets`, {
    data: {
      title: 'Migration (D6 check)',
      effort_points: 100,
      opened_by: alice.id,
      resolver_ids: [carol.id, alice.id, bob.id],
      weights: { [carol.id]: 1, [alice.id]: 3, [bob.id]: 3 }
    }
  });
  expect(resp.ok(), 'creating a custom-weighted ticket should succeed').toBeTruthy();
  const ticket = await resp.json();
  writeJson('d6_ticket.json', ticket);

  const shareByAgent = Object.fromEntries((ticket.shares || []).map((s) => [s.agent_id, s.share_points]));

  expect(
    shareByAgent[carol.id],
    'the resolver with the smallest fractional remainder should not receive a rounding point meant for someone else'
  ).toBe(14);
  expect(
    shareByAgent[alice.id],
    'the resolver with a larger fractional remainder should receive the rounding point'
  ).toBe(43);
  expect(shareByAgent[bob.id], 'the resolver with a larger fractional remainder should receive the rounding point').toBe(
    43
  );

  const total = (ticket.shares || []).reduce((sum, s) => sum + s.share_points, 0);
  expect(total, 'weighted shares must still add up to the full effort points, point for point').toBe(100);
});

test('[P2P] adding a new agent appears in the agent list and the "opened by" dropdown', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('people-list')).toBeVisible();

  const uniqueName = uniqueId('person');
  await page.getByTestId('person-name-input').fill(uniqueName);
  await page.getByTestId('add-person-form').locator('button[type="submit"]').click();

  await expect(page.getByTestId('people-list'), 'a newly added agent should show up in the agent list').toContainText(
    uniqueName
  );
  await expect(
    page.getByTestId('entry-given-by-select'),
    'a newly added agent should be selectable as who opened the ticket'
  ).toContainText(uniqueName);
});

test('[P2P] the ticket queue shows a newly opened ticket with its title and points', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const fixture = readFixture();
  const [alice, bob] = fixture.people;

  const uniqueTitle = uniqueId('ticket');
  await page.getByTestId('entry-description-input').fill(uniqueTitle);
  await page.getByTestId('entry-points-input').fill('5');
  await page.getByTestId('entry-given-by-select').selectOption(String(alice.id));
  await page.getByTestId(`recipient-${alice.id}`).check();
  await page.getByTestId(`recipient-${bob.id}`).check();
  await page.getByTestId('add-entry-form').locator('button[type="submit"]').click();

  await expect(page.getByTestId('entry-list'), 'the ticket queue should include the new ticket\'s title').toContainText(
    uniqueTitle
  );
  await expect(page.getByTestId('entry-list'), 'the ticket queue should include the new ticket\'s points').toContainText(
    '5 pts'
  );
});
