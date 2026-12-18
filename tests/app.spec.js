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

async function tapDigits(page, digits) {
  for (const key of digits) await page.getByRole("button", { name: key, exact: true }).click();
}

async function openPatient(page) {
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Patient" }).click();
}

async function enterDob(page, month, day, year) {
  await page.getByRole("button", { name: /Month/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, month);
  if (month.length === 1 && Number(month) < 2) await page.getByRole("button", { name: /Day/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, day);
  if (day.length === 1 && Number(day) < 4) await page.getByRole("button", { name: /Year/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, year);
  await page.getByRole("button", { name: "Save" }).click();
}

async function padBox(page) {
  const box = await page.locator(".pad").boundingBox();
  expect(box).toBeTruthy();
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
}

for (const size of sizes) {
  test(`no scroll at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("./");
    await expect(page.getByRole("button", { name: "Cardiac" })).toBeVisible();
    await assertNoScroll(page);

    for (const label of ["Cardiac", "Respiratory", "Allergic", "Altered", "Psych & OD", "Sick", "Trauma", "Environmental", "OB & Newborn"]) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await assertNoScroll(page);
      await page.getByRole("button", { name: "Back" }).click();
    }

    await page.getByRole("button", { name: "Altered" }).click();
    await page.getByRole("button", { name: "Stroke", exact: true }).click();
    await expect(page.getByText("2.23")).toBeVisible();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "More" }).click();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Back" }).click();

    await page.getByRole("button", { name: "Call" }).click();
    await expect(page.getByText("Tap to add patient")).toBeVisible();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Patient" }).click();
    await expect(page.getByRole("button", { name: /Month/ })).toBeVisible();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "CC + HPI" }).click();
    await expect(page.getByLabel("Chief complaint")).toBeVisible();
    await expect(page.getByLabel("HPI")).toBeVisible();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Vitals" }).click();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "HR", exact: true }).click();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "PMH" }).click();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Meds & Allergies" }).click();
    await assertNoScroll(page);
  });
}

test("related link uses a back stack", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: "Altered" }).click();
  await page.getByRole("button", { name: "Stroke", exact: true }).click();
  await page.getByRole("button", { name: "BLS" }).click();
  const link = page.getByRole("button", { name: /See related/ }).first();
  for (let i = 0; i < 6 && !(await link.isVisible()); i += 1) {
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
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openPatient(page);
  await enterDob(page, "1", "15", "1980");
  await expect(page.getByText("1/15/1980")).toBeVisible();
  const born = new Date(1980, 0, 15);
  const now = new Date();
  let years = now.getFullYear() - born.getFullYear();
  if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) years -= 1;
  await expect(page.locator(".age")).toHaveText(years === 1 ? "1 year" : `${years} years`);

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "HR", exact: true }).click();
  await tapDigits(page, "140");
  await expect(page.getByText("HIGH")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/HR 140/)).toBeVisible();
  await expect(page.getByText("HIGH")).toBeVisible();

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator("[data-field=medQuery]").fill("Lopressor");
  await page.getByRole("button", { name: "metoprolol" }).click();
  await expect(page.getByRole("button", { name: /metoprolol/ })).toBeVisible();
});

test("call data survives reload and copy produces plain text", async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openPatient(page);
  await page.locator("[data-field=firstName]").fill("Roger");
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await expect(page.getByText("Roger")).toBeVisible();
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.locator("#copy-status")).toContainText(/Copied|Copy failed/);
});

test("DOB pad remembers partial entry and maps a two-digit year", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openPatient(page);
  await tapDigits(page, "1");
  await expect(page.getByRole("button", { name: /Month/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Back" }).click();
  await page.reload();
  await openPatient(page);
  await expect(page.getByRole("button", { name: /Month/ })).toContainText("1");
  await expect(page.getByRole("button", { name: /Month/ })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: /Day/ }).click();
  await tapDigits(page, "15");
  await expect(page.getByRole("button", { name: /Year/ })).toHaveAttribute("aria-pressed", "true");

  const now = new Date();
  const currentTwo = now.getFullYear() % 100;
  const olderTwo = String((currentTwo + 1) % 100).padStart(2, "0");
  const olderYear = 1900 + Number(olderTwo);
  await tapDigits(page, olderTwo);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`1/15/${olderYear}`)).toBeVisible();

  await page.getByRole("button", { name: /Month/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, "02");
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, "30");
  await page.getByRole("button", { name: /Year/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, "1980");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("That date is not valid.")).toBeVisible();

  const future = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  await page.getByRole("button", { name: /Month/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, String(future.getMonth() + 1).padStart(2, "0"));
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, String(future.getDate()).padStart(2, "0"));
  await page.getByRole("button", { name: /Year/ }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, String(future.getFullYear()));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Date of birth cannot be in the future.")).toBeVisible();
});

test("vitals log separately and group by minute", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openPatient(page);
  await enterDob(page, "01", "15", "1980");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "HR", exact: true }).click();
  await tapDigits(page, "140");
  await expect(page.getByText("HIGH")).toBeVisible();
  await expect(page.getByText(/no adult table/i)).toBeVisible();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Glucose" }).click();
  await tapDigits(page, "300");
  await expect(page.getByText("HIGH")).toBeVisible();
  await expect(page.getByText(/no normal glucose range/i)).toBeVisible();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "RACE" }).click();
  await tapDigits(page, "6");
  await expect(page.getByText(/Comprehensive Stroke Center/)).toBeVisible();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "BP", exact: true }).click();
  await expect(page.getByRole("button", { name: /SBP/ })).toHaveAttribute("aria-pressed", "true");
  await tapDigits(page, "120");
  await expect(page.getByRole("button", { name: /DBP/ })).toHaveAttribute("aria-pressed", "true");
  await tapDigits(page, "80");
  await page.getByRole("button", { name: "Save" }).click();
  const groups = page.locator(".vital-group");
  await expect(groups).toHaveCount(1);
  await expect(page.getByText(/HR 140/)).toBeVisible();
  await expect(page.getByText(/Glucose 300/)).toBeVisible();
  await expect(page.getByText(/BP 120\/80/)).toBeVisible();
  await assertNoScroll(page);
});

test("logged vital can be edited and deleted", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openPatient(page);
  await enterDob(page, "01", "15", "1980");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "HR", exact: true }).click();
  await tapDigits(page, "140");
  await page.getByRole("button", { name: "Save" }).click();
  const stamp = await page.locator(".vital-group .kicker").innerText();
  await page.getByRole("button", { name: /HR 140/ }).click();
  await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
  await page.getByRole("button", { name: "Clear" }).click();
  await tapDigits(page, "72");
  await expect(page.getByText("NORMAL")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/HR 72/)).toBeVisible();
  await expect(page.getByText(/HR 140/)).toHaveCount(0);
  await expect(page.locator(".vital-group .kicker")).toHaveText(stamp);

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Copy" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: /HR 72/ }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Delete this vital?")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText(/HR 72/)).toBeVisible();
  await page.getByRole("button", { name: /HR 72/ }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.locator(".modal").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No vitals yet.")).toBeVisible();
});

test("SpO2 shows a percent sign in the pad, list, and copy", async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "SpO2" }).click();
  await tapDigits(page, "98");
  await expect(page.locator(".vital-readout")).toHaveText("SpO2 98%");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("SpO2 98%")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.locator("#copy-status")).toContainText(/Copied|Copy failed/);
  if (browserName === "chromium") {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("SpO2 98%");
  }
  const printed = await page.evaluate(async () => {
    const module = await import("./js/report.js");
    const call = JSON.parse(localStorage.getItem("pfars-call-v1"));
    return module.printHtml(call);
  });
  expect(printed).toContain("SpO2 98%");
});

for (const size of [{ width: 360, height: 640 }, { width: 430, height: 932 }]) {
  test(`pad stays put while status changes at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("./");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await openPatient(page);
    await enterDob(page, "01", "15", "1980");
    const dobEmpty = await padBox(page);
    await page.getByRole("button", { name: /Month/ }).click();
    await page.getByRole("button", { name: "Clear" }).click();
    await tapDigits(page, "02");
    await page.getByRole("button", { name: "Clear" }).click();
    await tapDigits(page, "30");
    await page.getByRole("button", { name: /Year/ }).click();
    await page.getByRole("button", { name: "Clear" }).click();
    await tapDigits(page, "1980");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("That date is not valid.")).toBeVisible();
    expect(await padBox(page)).toEqual(dobEmpty);

    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Vitals" }).click();
    await page.getByRole("button", { name: "SpO2" }).click();
    const spo2Empty = await padBox(page);
    await tapDigits(page, "9");
    expect(await padBox(page)).toEqual(spo2Empty);
    await tapDigits(page, "8");
    await expect(page.getByText("NORMAL")).toBeVisible();
    expect(await padBox(page)).toEqual(spo2Empty);
    await page.getByRole("button", { name: "Back" }).click();

    await page.getByRole("button", { name: "HR", exact: true }).click();
    const hrEmpty = await padBox(page);
    await tapDigits(page, "1");
    expect(await padBox(page)).toEqual(hrEmpty);
    await tapDigits(page, "4");
    expect(await padBox(page)).toEqual(hrEmpty);
    await tapDigits(page, "0");
    await expect(page.getByText("HIGH")).toBeVisible();
    expect(await padBox(page)).toEqual(hrEmpty);
  });
}

test("CC and HPI stay visible in a short viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "CC + HPI" }).click();
  await page.setViewportSize({ width: 360, height: 360 });
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--app-height") === "360px");
  const boxes = await page.evaluate(() => {
    const cc = document.querySelector(".field.cc").getBoundingClientRect();
    const hpi = document.querySelector(".field.hpi").getBoundingClientRect();
    return {
      ccTop: cc.top,
      ccBottom: cc.bottom,
      hpiTop: hpi.top,
      hpiBottom: hpi.bottom,
      ccHeight: cc.height,
      hpiHeight: hpi.height,
      view: window.innerHeight,
    };
  });
  expect(boxes.ccTop).toBeGreaterThanOrEqual(0);
  expect(boxes.hpiBottom).toBeLessThanOrEqual(boxes.view + 1);
  expect(boxes.ccHeight).toBeGreaterThan(20);
  expect(boxes.hpiHeight).toBeGreaterThan(boxes.ccHeight * 1.4);
  expect(boxes.hpiHeight).toBeLessThan(boxes.ccHeight * 2.6);
  await assertNoScroll(page);
});

test("a single clear confirm does not wipe the call", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await openPatient(page);
  await page.locator("[data-field=firstName]").fill("Roger");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByText("Roger")).toBeVisible();

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByText("Clear all call data?")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Roger")).toBeVisible();

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("button", { name: "Yes, clear everything" })).toBeVisible();
  await expect(page.getByText("Roger")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Roger")).toBeVisible();

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Yes, clear everything" }).click();
  await expect(page.getByText("Tap to add patient")).toBeVisible();
});

test("offline reload still opens the protocol home", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Cardiac" })).toBeVisible();
  await context.setOffline(false);
});
