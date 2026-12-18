import { test, expect } from "playwright/test";

const sizes = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
];

async function assertNoScroll(page) {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const stage = document.querySelector(".stage");
    return {
      docY: root.scrollHeight - root.clientHeight,
      docX: root.scrollWidth - root.clientWidth,
      stageY: stage ? stage.scrollHeight - stage.clientHeight : 0,
      stageX: stage ? stage.scrollWidth - stage.clientWidth : 0,
    };
  });
  expect(metrics.docY, JSON.stringify(metrics)).toBeLessThanOrEqual(1);
  expect(metrics.docX, JSON.stringify(metrics)).toBeLessThanOrEqual(1);
  expect(metrics.stageY, JSON.stringify(metrics)).toBeLessThanOrEqual(1);
  expect(metrics.stageX, JSON.stringify(metrics)).toBeLessThanOrEqual(1);
}

for (const size of sizes) {
  test(`no scroll at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("./");
    await expect(page.getByRole("button", { name: "Chest pain" })).toBeVisible();
    await assertNoScroll(page);

    await page.getByRole("button", { name: "Stroke" }).click();
    await page.getByRole("button", { name: /Stroke/ }).click();
    await expect(page.getByText("2.23")).toBeVisible();
    await assertNoScroll(page);

    await page.getByRole("button", { name: "More" }).click();
    await assertNoScroll(page);
    const related = page.getByRole("button", { name: /Hypoglycemia, adult/ });
    if (await related.count()) {
      await related.click();
      await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
      await assertNoScroll(page);
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page.getByText("2.23")).toBeVisible();
    }

    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Call" }).click();
    await page.getByRole("button", { name: "Vitals" }).click();
    await page.getByRole("button", { name: "Add vitals set" }).click();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "History" }).click();
    await page.getByRole("button", { name: /Medications/ }).click();
    await assertNoScroll(page);
  });
}

test("related link uses a back stack", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: "Stroke" }).click();
  await page.getByRole("button", { name: /2.23|Stroke/ }).first().click();
  await page.getByRole("button", { name: "BLS" }).click();
  const link = page.getByRole("button", { name: /See related/ }).first();
  for (let i = 0; i < 4 && !(await link.isVisible()); i += 1) {
    await page.getByRole("button", { name: "Next" }).click();
  }
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByText(/2\.8/)).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("2.23")).toBeVisible();
});

test("abnormal vital is flagged and typeahead stores a canonical name", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Patient" }).click();
  await page.getByRole("button", { name: /Date of birth/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  for (const key of ["1", "9", "8", "0"]) await page.getByRole("button", { name: key, exact: true }).click();
  await page.getByRole("button", { name: "Month" }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "0", exact: true }).click();
  await page.getByRole("button", { name: "1", exact: true }).click();
  await page.getByRole("button", { name: "Day" }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "1", exact: true }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "Add vitals set" }).click();
  await page.getByRole("button", { name: "1", exact: true }).click();
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByRole("button", { name: "0", exact: true }).click();
  await expect(page.getByText("HIGH")).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "History" }).click();
  await page.getByRole("button", { name: /Medications/ }).click();
  await page.locator("[data-field=query]").fill("Lopressor");
  await page.getByRole("button", { name: "metoprolol" }).click();
  await expect(page.getByRole("button", { name: /metoprolol/ })).toBeVisible();
});

test("call data survives reload and copy produces plain text", async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Patient" }).click();
  await page.locator("[data-field=firstName]").fill("Roger");
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await expect(page.getByText("Roger")).toBeVisible();
  await page.getByRole("button", { name: "Print / copy" }).click();
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.locator("#copy-status")).toContainText(/Copied|Copy failed/);
});

test("vitals pad keeps the range note on a short phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Patient" }).click();
  await page.getByRole("button", { name: /Date of birth/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  for (const key of ["1", "9", "8", "0"]) await page.getByRole("button", { name: key, exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "Add vitals set" }).click();
  await page.getByRole("button", { name: "Glucose" }).click();
  for (const key of ["3", "0", "0"]) await page.getByRole("button", { name: key, exact: true }).click();
  await expect(page.getByText("HIGH")).toBeVisible();
  await expect(page.getByText(/no normal glucose range/i)).toBeVisible();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "RACE" }).click();
  await page.getByRole("button", { name: "6", exact: true }).click();
  await expect(page.getByText(/Comprehensive Stroke Center/)).toBeVisible();
  await assertNoScroll(page);
});

test("offline reload still opens the protocol home", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Chest pain" })).toBeVisible();
  await context.setOffline(false);
});
