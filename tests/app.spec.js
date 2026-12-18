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
    await expect(page.locator(".tabs")).toHaveCount(0);
    await expect(page.locator(".pager")).toHaveCount(0);
    await expect(page.getByText("Medic will:")).toBeVisible();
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
  const link = page.locator("[data-act=related][data-id='2.8A']");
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
  await page.getByRole("button", { name: "Lopressor (metoprolol)", exact: true }).click();
  await expect(page.getByRole("button", { name: "Lopressor (metoprolol)", exact: true })).toBeVisible();
  await expect(page.getByText("Suggested PMH")).toHaveCount(0);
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
  await page.getByRole("button", { name: "Facial Palsy, 2, Mod/Severe" }).click();
  await page.getByRole("button", { name: "Arm Motor, 2, Severe" }).click();
  await page.getByRole("button", { name: "Leg Motor, 2, Severe" }).click();
  await expect(page.locator(".race-total")).toContainText("RACE 6");
  await expect(page.getByText("Possible LVO")).toBeVisible();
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

for (const size of sizes) {
  test(`RACE grid at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("./");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "Call" }).click();
    await page.getByRole("button", { name: "Vitals" }).click();
    await page.getByRole("button", { name: "RACE" }).click();
    await expect(page.locator(".pad")).toHaveCount(0);
    await expect(page.locator(".race-total")).toContainText("RACE —");
    await assertNoScroll(page);

    const absent = page.getByRole("button", { name: "Facial Palsy, 0, Absent" });
    const mild = page.getByRole("button", { name: "Facial Palsy, 1, Mild" });
    const na = page.getByRole("button", { name: "Head/Gaze Dev., 2, N/A" });
    await expect(na).toBeDisabled();
    await expect(na).toHaveAttribute("aria-pressed", "false");

    await absent.click();
    await expect(absent).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".race-total")).toContainText("RACE 0");
    await mild.click();
    await expect(absent).toHaveAttribute("aria-pressed", "false");
    await expect(mild).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".race-total")).toContainText("RACE 1");
    await mild.click();
    await expect(mild).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".race-total")).toContainText("RACE —");

    const aphasia = page.getByRole("button", { name: "Aphasia*, 2, Neither" });
    const agnosia = page.getByRole("button", { name: "Agnosia+, 2, Misses both" });
    await aphasia.click();
    await expect(aphasia).toHaveAttribute("aria-pressed", "true");
    await agnosia.click();
    await expect(aphasia).toHaveAttribute("aria-pressed", "false");
    await expect(agnosia).toHaveAttribute("aria-pressed", "true");
    await agnosia.click();

    await page.getByRole("button", { name: "Facial Palsy, 2, Mod/Severe" }).click();
    await page.getByRole("button", { name: "Arm Motor, 2, Severe" }).click();
    await page.getByRole("button", { name: "Leg Motor, 1, Moderate" }).click();
    await expect(page.locator(".race-total")).toContainText("RACE 5");
    await expect(page.getByText("Possible LVO")).toHaveCount(0);
    await page.getByRole("button", { name: "Leg Motor, 2, Severe" }).click();
    await expect(page.locator(".race-total")).toContainText("RACE 6");
    await expect(page.getByText("Possible LVO")).toBeVisible();
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Save" }).click();

    const stamp = await page.locator(".vital-group .kicker").innerText();
    await expect(page.getByRole("button", { name: /RACE 6/ })).toBeVisible();
    await page.getByRole("button", { name: /RACE 6/ }).click();
    await expect(page.getByRole("button", { name: "Facial Palsy, 2, Mod/Severe" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Arm Motor, 2, Severe" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Leg Motor, 2, Severe" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    await page.getByRole("button", { name: "Head/Gaze Dev., 1, Present" }).click();
    await expect(page.locator(".race-total")).toContainText("RACE 7");
    await assertNoScroll(page);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator(".vital-group .kicker")).toHaveText(stamp);
    await expect(page.getByRole("button", { name: /RACE 7/ })).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("pfars-call-v1")).vitals.find((item) => item.kind === "race"));
    expect(stored.value).toBe(7);
    expect(stored.time).toBe(stamp);
    expect(stored.items).toMatchObject({ face: 2, arm: 2, leg: 2, gaze: 1, aphasia: null, agnosia: null });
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

test("brand search shows Brand (generic) and the chip keeps it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator("[data-field=medQuery]").fill("vyva");
  const vyvanse = page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true });
  await expect(vyvanse).toBeVisible();
  await expect(page.getByText("Suggested PMH")).toHaveCount(0);
  await assertNoScroll(page);
  await vyvanse.click();
  await expect(page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("pfars-call-v1")).medications);
  expect(saved).toContain("Vyvanse (lisdexamfetamine)");

  await page.locator("[data-field=medQuery]").fill("lisdexamfetamine");
  await expect(page.getByRole("button", { name: /lisdexamfetamine \(Vyvanse/ })).toBeVisible();

  await page.locator("[data-field=medQuery]").fill("toprol");
  await expect(page.getByRole("button", { name: "Toprol (metoprolol)", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Toprol XL (metoprolol)", exact: true })).toBeVisible();
});

test("removing a history chip takes a second tap", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "PMH" }).click();
  await page.locator("[data-field=query]").fill("Heart failure");
  await page.getByRole("button", { name: "Add typed" }).click();
  const pmh = () => page.evaluate(() => JSON.parse(localStorage.getItem("pfars-call-v1")).pmh);

  await page.getByRole("button", { name: "Heart failure", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Heart failure?" })).toBeVisible();
  expect(await pmh()).toContain("Heart failure");
  await page.getByLabel("Search or type a condition").click();
  await expect(page.getByRole("button", { name: "Heart failure", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Heart failure?" })).toHaveCount(0);
  expect(await pmh()).toContain("Heart failure");

  await page.getByRole("button", { name: "Heart failure", exact: true }).click();
  await page.waitForTimeout(4200);
  await expect(page.getByRole("button", { name: "Heart failure", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Heart failure?" })).toHaveCount(0);

  await page.getByRole("button", { name: "Heart failure", exact: true }).click();
  await page.getByRole("button", { name: "Remove Heart failure?" }).click();
  expect(await pmh()).not.toContain("Heart failure");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator("[data-field=medQuery]").fill("vyva");
  await page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true }).click();
  await page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true }).click();
  const meds = () => page.evaluate(() => JSON.parse(localStorage.getItem("pfars-call-v1")).medications);
  expect(await meds()).toContain("Vyvanse (lisdexamfetamine)");
  await page.getByRole("button", { name: "Remove Vyvanse (lisdexamfetamine)?" }).click();
  expect(await meds()).not.toContain("Vyvanse (lisdexamfetamine)");

  await page.locator("[data-field=allergyQuery]").fill("penicillin");
  await page.locator(".list-block").nth(1).getByRole("button", { name: "Add typed" }).click();
  await page.getByRole("button", { name: "penicillin", exact: true }).click();
  const allergies = () => page.evaluate(() => JSON.parse(localStorage.getItem("pfars-call-v1")).allergies);
  expect(await allergies()).toContain("penicillin");
  await page.getByRole("button", { name: "Remove penicillin?" }).click();
  expect(await allergies()).not.toContain("penicillin");
});

for (const size of sizes) {
  test(`every protocol variation fits at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("./");
    const categories = ["Cardiac", "Respiratory", "Allergic", "Altered", "Psych & OD", "Sick", "Trauma", "Environmental", "OB & Newborn"];
    for (const category of categories) {
      await page.getByRole("button", { name: category, exact: true }).click();
      await expect(page.locator(".tabs")).toHaveCount(0);
      await expect(page.locator(".pager")).toHaveCount(0);
      const labels = await page.locator(".var-row button").allInnerTexts();
      for (const band of ["Adult", "Peds"]) {
        await page.getByRole("button", { name: band, exact: true }).click();
        for (const label of labels) {
          await page.locator(".var-row").getByRole("button", { name: label, exact: true }).click();
          await expect(page.getByText("Medic will:")).toBeVisible();
          try {
            await assertNoScroll(page);
          } catch (error) {
            throw new Error(`${category} / ${band} / ${label}: ${error.message}`);
          }
        }
      }
      await page.getByRole("button", { name: "Back" }).click();
    }
  });
}

test("None and NKDA toggle on the search row", async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();

  await page.getByRole("button", { name: "PMH" }).click();
  const pmhSearch = page.getByLabel("Search or type a condition");
  const pmhNone = page.getByRole("button", { name: "None", exact: true });
  await expect(pmhNone).toHaveAttribute("aria-pressed", "false");
  await pmhNone.click();
  await expect(pmhNone).toHaveAttribute("aria-pressed", "true");
  await expect(pmhSearch).not.toHaveAttribute("disabled");
  await expect(pmhSearch).toHaveAttribute("placeholder", "None recorded");
  await assertNoScroll(page);
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "PMH" }).click();
  await expect(page.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Search or type a condition").click();
  await expect(page.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.locator("[data-field=query]").fill("Asthma");
  await page.getByRole("button", { name: "Add typed" }).click();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await expect(page.getByRole("button", { name: "Clear for None?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Asthma", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add typed" }).click();
  await expect(page.getByRole("button", { name: "Clear for None?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Asthma", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await page.getByRole("button", { name: "Clear for None?" }).click();
  await expect(page.getByRole("button", { name: "Asthma", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator(".list-block").nth(0).getByRole("button", { name: "None", exact: true }).click();
  await expect(page.locator("#medQuery")).toHaveAttribute("placeholder", "None recorded");
  await expect(page.locator("#medQuery")).not.toHaveAttribute("disabled");
  await page.locator("#medQuery").click();
  await expect(page.locator(".list-block").nth(0).getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.locator("[data-field=medQuery]").fill("vyva");
  await page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true }).click();
  await page.locator(".list-block").nth(0).getByRole("button", { name: "None", exact: true }).click();
  await expect(page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear for None?" }).click();
  await expect(page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true })).toHaveCount(0);

  await page.locator(".list-block").nth(1).getByRole("button", { name: "NKDA", exact: true }).click();
  await expect(page.locator("#allergyQuery")).toHaveAttribute("placeholder", "None recorded");
  await expect(page.locator("#allergyQuery")).not.toHaveAttribute("disabled");
  await page.locator("[data-field=allergyQuery]").fill("penicillin");
  await page.locator(".list-block").nth(1).getByRole("button", { name: "Add typed" }).click();
  await expect(page.locator(".list-block").nth(1).getByRole("button", { name: "NKDA", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.locator(".list-block").nth(1).getByRole("button", { name: "NKDA", exact: true }).click();
  await expect(page.getByRole("button", { name: "penicillin", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear for NKDA?" }).click();
  await expect(page.getByRole("button", { name: "penicillin", exact: true })).toHaveCount(0);
  await expect(page.locator(".list-block").nth(1).getByRole("button", { name: "NKDA", exact: true })).toHaveAttribute("aria-pressed", "true");
  await assertNoScroll(page);

  await page.getByRole("button", { name: "Back" }).click();
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.getByRole("button", { name: "Copy" }).click();
  if (browserName === "chromium") {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toMatch(/PAST MEDICAL HISTORY\nNone/);
    expect(text).toMatch(/MEDICATIONS\nNone/);
    expect(text).toMatch(/ALLERGIES\nNKDA/);
  }
  const printed = await page.evaluate(async () => {
    const module = await import("./js/report.js");
    const call = JSON.parse(localStorage.getItem("pfars-call-v1"));
    return `${module.plainText(call)}\n${module.printHtml(call)}`;
  });
  expect(printed).toContain("None");
  expect(printed).toContain("NKDA");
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
