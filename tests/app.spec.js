import { test, expect } from "playwright/test";

const sizes = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 402, height: 874 },
  { width: 412, height: 915 },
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
  await tapDigits(page, month);
  if (month.length === 1 && Number(month) < 2) await page.getByRole("button", { name: /Day/ }).click();
  await tapDigits(page, day);
  if (day.length === 1 && Number(day) < 4) await page.getByRole("button", { name: /Year/ }).click();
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
    await expect(page.locator(".als-strip")).toBeVisible();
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
  await tapDigits(page, "02");
  await tapDigits(page, "30");
  await page.getByRole("button", { name: /Year/ }).click();
  await tapDigits(page, "1980");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("That date is not valid.")).toBeVisible();

  const future = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  await page.getByRole("button", { name: /Month/ }).click();
  await tapDigits(page, String(future.getMonth() + 1).padStart(2, "0"));
  await tapDigits(page, String(future.getDate()).padStart(2, "0"));
  await page.getByRole("button", { name: /Year/ }).click();
  await tapDigits(page, String(future.getFullYear()));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Date of birth cannot be in the future.")).toBeVisible();
});

test("vitals log separately and group by minute", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-06-15T10:15:10") });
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
  await expect(page.getByText(/Adult normal HR: 60–100/i)).toBeVisible();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Glucose" }).click();
  await tapDigits(page, "300");
  await expect(page.getByText("HIGH")).toBeVisible();
  await expect(page.getByText(/CDC diabetes range: 200 mg\/dL or higher/i)).toBeVisible();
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
    const call = JSON.parse(localStorage.getItem("pocket-pro-call-v1"));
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
    await tapDigits(page, "02");
    await tapDigits(page, "30");
    await page.getByRole("button", { name: /Year/ }).click();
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

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).vitals.find((item) => item.kind === "race"));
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
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).medications);
  expect(saved).toContain("Vyvanse (lisdexamfetamine)");

  await page.locator("[data-field=medQuery]").fill("lisdexamfetamine");
  await expect(page.getByRole("button", { name: "lisdexamfetamine", exact: true })).toBeVisible();

  await page.locator("[data-field=medQuery]").fill("metopr");
  const metoprolol = page.getByRole("button", { name: "metoprolol", exact: true });
  await expect(metoprolol).toBeVisible();
  await metoprolol.click();
  await expect(page.getByRole("button", { name: "metoprolol", exact: true })).toBeVisible();
  await page.locator(".med-chip-group .chip-main", { hasText: "metoprolol" }).click();
  await expect(page.getByText(/Generic: metoprolol/)).toBeVisible();
  await expect(page.getByText(/Brands: Lopressor, Toprol XL/)).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();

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
  await page.locator("#suggest-pmh button").first().click();
  const pmh = () => page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).pmh);

  await page.getByRole("button", { name: "Remove Heart failure", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove Heart failure?" })).toBeVisible();
  expect(await pmh()).toContain("Heart failure");
  await page.getByLabel("Search or type a condition").click();
  await expect(page.getByRole("button", { name: "Heart failure", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Heart failure?" })).toHaveCount(0);
  expect(await pmh()).toContain("Heart failure");

  await page.getByRole("button", { name: "Remove Heart failure", exact: true }).click();
  await page.waitForTimeout(4200);
  await expect(page.getByRole("button", { name: "Heart failure", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Heart failure?" })).toHaveCount(0);

  await page.getByRole("button", { name: "Remove Heart failure", exact: true }).click();
  await page.getByRole("button", { name: "Remove Heart failure?" }).click();
  expect(await pmh()).not.toContain("Heart failure");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator("[data-field=medQuery]").fill("vyva");
  await page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true }).click();
  await page.getByRole("button", { name: "Remove Vyvanse (lisdexamfetamine)", exact: true }).click();
  const meds = () => page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).medications);
  expect(await meds()).toContain("Vyvanse (lisdexamfetamine)");
  await page.getByRole("button", { name: "Remove Vyvanse (lisdexamfetamine)?" }).click();
  expect(await meds()).not.toContain("Vyvanse (lisdexamfetamine)");

  await page.getByRole("tab", { name: /Allergies/ }).click();
  await page.locator("[data-field=allergyQuery]").fill("penicillin");
  await page.locator("#suggest-allergies button").first().click();
  await page.getByRole("button", { name: "Penicillin", exact: true }).click();
  const allergies = () => page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).allergies);
  expect(await allergies()).toContain("Penicillin");
  await page.getByRole("button", { name: "Remove Penicillin?" }).click();
  expect(await allergies()).not.toContain("Penicillin");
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
          await expect(page.locator(".als-strip")).toBeVisible();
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
  await page.locator("#suggest-pmh button").first().click();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await expect(page.getByRole("button", { name: "Clear for None?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Asthma", exact: true })).toBeVisible();
  await page.locator("[data-field=query]").fill("Asthma");
  await page.locator("#suggest-pmh button").first().click();
  await expect(page.getByRole("button", { name: "Clear for None?" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Asthma", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await page.getByRole("button", { name: "Clear for None?" }).click();
  await expect(page.getByRole("button", { name: "Asthma", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await expect(page.locator("#medQuery")).toHaveAttribute("placeholder", "None recorded");
  await expect(page.locator("#medQuery")).not.toHaveAttribute("disabled");
  await page.locator("#medQuery").click();
  await expect(page.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.locator("[data-field=medQuery]").fill("vyva");
  await page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true }).click();
  await page.getByRole("button", { name: "None", exact: true }).click();
  await expect(page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear for None?" }).click();
  await expect(page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true })).toHaveCount(0);

  await page.getByRole("tab", { name: /Allergies/ }).click();
  await page.getByRole("button", { name: "NKDA", exact: true }).click();
  await expect(page.locator("#allergyQuery")).toHaveAttribute("placeholder", "None recorded");
  await expect(page.locator("#allergyQuery")).not.toHaveAttribute("disabled");
  await page.locator("[data-field=allergyQuery]").fill("penicillin");
  await page.locator("#suggest-allergies button").first().click();
  await expect(page.getByRole("button", { name: "NKDA", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "NKDA", exact: true }).click();
  await expect(page.getByRole("button", { name: "Penicillin", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear for NKDA?" }).click();
  await expect(page.getByRole("button", { name: "Penicillin", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "NKDA", exact: true })).toHaveAttribute("aria-pressed", "true");
  await assertNoScroll(page);

  await page.getByRole("button", { name: "Back" }).click();
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.getByRole("button", { name: "Copy" }).click();
  if (browserName === "chromium") {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toMatch(/PAST MEDICAL HISTORY\r?\nNone/);
    expect(text).toMatch(/MEDICATIONS\r?\nNone/);
    expect(text).toMatch(/ALLERGIES\r?\nNKDA/);
  }
  const printed = await page.evaluate(async () => {
    const module = await import("./js/report.js");
    const call = JSON.parse(localStorage.getItem("pocket-pro-call-v1"));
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

test("dual workspace stacks, contextual back, med links, ALS cards, and handoff page", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Cardiac -> CHF -> related COPD/CPAP -> Back to CHF -> switch to Call -> back to Protocols
  await page.getByRole("button", { name: "Cardiac", exact: true }).click();
  await page.getByRole("button", { name: "CHF", exact: true }).click();
  await expect(page.getByText("3.3")).toBeVisible();
  await page.locator("[data-act=related][data-id='5.3']").click();
  await expect(page.getByText("5.3")).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to CHF" })).toBeVisible();
  await page.getByRole("button", { name: "Back to CHF" }).click();
  await expect(page.getByText("3.3")).toBeVisible();

  // Switch to Call workspace, enter data, switch back to Protocols and verify CHF is preserved
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Patient" }).click();
  await page.locator("[data-field=firstName]").fill("Jane");
  await page.getByRole("button", { name: "Back to Call" }).click();
  await page.getByRole("button", { name: "Protocols" }).click();
  await expect(page.getByText("3.3")).toBeVisible();

  // Respiratory -> Asthma -> Albuterol med reference link
  await page.getByRole("button", { name: "Back to Home" }).click();
  await page.getByRole("button", { name: "Respiratory", exact: true }).click();
  await page.locator(".var-row").getByRole("button", { name: "Asthma", exact: true }).click();
  await page.getByRole("link", { name: "Albuterol", exact: true }).click();
  await expect(page.getByText("BLS Dose")).toBeVisible();
  await expect(page.getByText("Contraindications / Hold")).toBeVisible();

  // ALS Dispatch Criteria screen filters cleanly without pagination
  await page.getByRole("button", { name: "Protocols", exact: true }).click();
  await page.getByRole("link", { name: "ALS dispatch criteria" }).click();
  await expect(page.getByText("NJ EMD Card")).toBeVisible();
  await page.getByRole("button", { name: "Stroke / CVA" }).click();
  await expect(page.getByText("New one-sided weakness")).toBeVisible();

  // Handoff opens organized Handoff & Print page with Share QR, Print, Copy
  await page.getByRole("button", { name: "Call", exact: true }).click();
  await page.getByRole("button", { name: "Handoff" }).click();
  await expect(page.getByRole("heading", { name: "Handoff & Print" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share QR" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Print", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(page.getByText("Jane")).toBeVisible();
  const bodyText = await page.locator("body").innerText();
  expect(bodyText.toLowerCase()).not.toContain("p" + "fars");
});

test("med-to-condition cross-check and tappable home med quick reference", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator("[data-field=medQuery]").fill("sildenafil");
  await page.getByRole("button", { name: /sildenafil/ }).first().click();

  // Non-blocking prompt shows linked conditions without auto-adding to PMH
  await expect(page.getByText("Possible PMH from meds")).toBeVisible();
  const pmhBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).pmh);
  expect(pmhBefore).toEqual([]);

  // 1-tap + Add chip adds condition to PMH
  await page.getByRole("button", { name: "+ Pulmonary hypertension" }).click();
  const pmhAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("pocket-pro-call-v1")).pmh);
  expect(pmhAfter).toContain("Pulmonary hypertension");
  await assertNoScroll(page);

  // Tapping home med chip opens Quick Reference Sheet with emsNote & clickable condition links
  await page.locator(".med-chip-group .chip-main").first().click();
  await expect(page.getByText("EMS Reference Note")).toBeVisible();
  await expect(page.getByText(/NJ ACS pearl: avoid nitroglycerin/i)).toBeVisible();
  await page.getByRole("link", { name: "Erectile dysfunction" }).click();
  await expect(page.getByRole("heading", { name: "Erectile dysfunction" })).toBeVisible();
  await page.getByRole("button", { name: "Call" }).click();
  await expect(page.getByRole("heading", { name: "Call Notes" })).toBeVisible();

  // Check Vyvanse (lisdexamfetamine) rich med details (class, brands, RxCUI, vitals/missed effects, protocols)
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.locator("[data-field=medQuery]").fill("vyva");
  await page.getByRole("button", { name: "Vyvanse (lisdexamfetamine)", exact: true }).click();
  await page.locator(".med-chip-group .chip-main", { hasText: "Vyvanse" }).click();
  await expect(page.getByText("CNS stimulant")).toBeVisible();
  await expect(page.getByText(/RxNorm CUI 700810/)).toBeVisible();
  await expect(page.getByText(/Vitals \/ Effects:/)).toBeVisible();
  await expect(page.getByText(/Missed \/ Excess:/)).toBeVisible();
  await expect(page.getByText("Related NJ BLS Protocols")).toBeVisible();
});

test("live call-aware contraindications, dose limits, and intervention logging", async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Check ACS Nitroglycerin before BP is logged -> NEED BP
  await page.getByRole("button", { name: "Cardiac", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Nitroglycerin" })).toContainText("NEED BP");

  // Log low SBP 92 and sildenafil -> HOLD
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "BP", exact: true }).click();
  await tapDigits(page, "92");
  await page.getByRole("button", { name: "Next" }).click();
  await tapDigits(page, "60");
  await page.getByRole("button", { name: "Save" }).click();

  await page.getByRole("button", { name: "Protocols" }).click();
  await expect(page.locator(".med-row", { hasText: "Nitroglycerin" })).toContainText("HOLD");

  // Update BP to 124/78 -> Nitroglycerin OK; test logging 2 doses -> 1 dose remaining
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: /BP 92\/60/ }).click();
  await tapDigits(page, "124");
  await tapDigits(page, "78");
  await page.getByRole("button", { name: "Save" }).click();

  await page.getByRole("button", { name: "Protocols" }).click();
  const ntgRow = page.locator(".med-row", { hasText: "Nitroglycerin" });
  await expect(ntgRow).toContainText("OK");
  await ntgRow.getByRole("button", { name: "Log" }).click();
  await expect(page.getByText(/SBP 124 >= 100 · 3 of 3 doses left/)).toBeVisible();
  await page.getByRole("button", { name: "Log Own Nitro" }).click();
  await expect(page.locator("#proto-toast")).toContainText("Logged Own Nitro");

  // Log 2nd dose -> 1 dose remaining
  await page.locator(".med-row", { hasText: "Nitroglycerin" }).getByRole("button", { name: "Log" }).click();
  await page.getByRole("button", { name: "Log Own Nitro" }).click();
  await page.locator(".med-row", { hasText: "Nitroglycerin" }).getByRole("button", { name: "Log" }).click();
  await expect(page.getByText(/1 dose remaining/)).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();

  // Log Aspirin 3 x 81 mg tablets (243 mg) from ACS without text input box
  await page.locator(".med-row", { hasText: "Aspirin" }).getByRole("button", { name: "Log" }).click();
  await expect(page.locator("#intDetail")).toHaveCount(0);
  await page.getByRole("button", { name: /3 × 81 mg tablets/ }).click();
  await page.getByRole("button", { name: "Log Aspirin" }).click();

  // Log OPA from Call Hub Interventions
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Back to Call" }).click();
  await page.getByRole("button", { name: /Interventions/ }).click();
  await assertNoScroll(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await assertNoScroll(page);
  await page.setViewportSize({ width: 402, height: 874 });
  const pickRows = await page.locator(".int-pick").evaluateAll((rows) =>
    rows.map((row) => Array.from(row.querySelectorAll("button")).map((b) => b.innerText.trim()))
  );
  expect(pickRows).toEqual([
    ["Nasal", "NRB", "CPAP", "BVM"],
    ["OPA", "NPA", "Trach"],
    ["Aspirin", "Albuterol", "Epipen"],
    ["Glucose", "Naloxone", "Own MDI", "Own Nitro"],
  ]);
  await page.getByRole("button", { name: "OPA", exact: true }).click();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "Log OPA" }).click();
  await expect(page.getByText(/OPA · OPA placed/)).toBeVisible();

  // Verify Handoff & Print and Copy include chronological interventions
  await page.getByRole("button", { name: "Back to Call" }).click();
  if (browserName === "chromium") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.getByRole("button", { name: "Copy" }).click();
  if (browserName === "chromium") {
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("INTERVENTIONS");
    expect(text).toContain("Own nitroglycerin");
    expect(text).toContain("3 × 81 mg tablets");
    expect(text).toContain("OPA");
  }
  await page.getByRole("button", { name: "Handoff" }).click();
  await expect(page.locator(".handoff-doc")).toContainText("Own nitroglycerin");
  await expect(page.locator(".handoff-doc")).toContainText("OPA");
  const sectionHeads = await page.locator(".handoff-doc h3").allInnerTexts();
  expect(sectionHeads.slice(-3).map((s) => s.toUpperCase())).toEqual([
    "ALLERGIES",
    "HOME MEDICATIONS",
    "PAST MEDICAL HISTORY",
  ]);
});

test("HR x4, RR x2, BP Palp DBP, and Lung Sounds grid", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  await openPatient(page);
  await enterDob(page, "01", "15", "1980");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();

  // HR x4 keeps pad fixed
  await page.getByRole("button", { name: "HR", exact: true }).click();
  const hrBox = await padBox(page);
  await tapDigits(page, "18");
  expect(await padBox(page)).toEqual(hrBox);
  await page.getByRole("button", { name: "× 4" }).click();
  await expect(page.locator(".vital-readout")).toHaveText("HR 72");
  await expect(page.getByText("NORMAL")).toBeVisible();
  expect(await padBox(page)).toEqual(hrBox);
  await page.getByRole("button", { name: "Save" }).click();

  // RR x2 keeps pad fixed
  await page.getByRole("button", { name: "RR", exact: true }).click();
  const rrBox = await padBox(page);
  await tapDigits(page, "8");
  await page.getByRole("button", { name: "× 2" }).click();
  await expect(page.locator(".vital-readout")).toHaveText("RR 16");
  await expect(page.getByText("NORMAL")).toBeVisible();
  expect(await padBox(page)).toEqual(rrBox);
  await page.getByRole("button", { name: "Save" }).click();

  // BP Palp DBP & restore 0 on digit entry
  await page.getByRole("button", { name: "BP", exact: true }).click();
  const bpBox = await padBox(page);
  await tapDigits(page, "110");
  await expect(page.getByRole("button", { name: "Palp", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Palp", exact: true }).click();
  await expect(page.locator(".vital-readout")).toHaveText("BP 110/Palp");
  expect(await padBox(page)).toEqual(bpBox);
  await page.getByRole("button", { name: "Erase digit" }).click();
  await expect(page.getByRole("button", { name: "Palp", exact: true })).toBeVisible();
  await tapDigits(page, "8");
  await expect(page.getByRole("button", { name: "0", exact: true })).toBeVisible();
  await tapDigits(page, "0");
  await expect(page.locator(".vital-readout")).toHaveText("BP 110/80");
  await page.getByRole("button", { name: "Save" }).click();

  // Lung Sounds 2-column stateful grid
  await page.getByRole("button", { name: "Lung Sounds" }).click();
  await assertNoScroll(page);
  await page.getByRole("button", { name: "Patient Left, Wheezes" }).click();
  await page.getByRole("button", { name: "Patient Right, Normal / Clear" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Lungs L: Wheezes · R: Normal \/ Clear/)).toBeVisible();
  await page.getByRole("button", { name: /Lungs L: Wheezes/ }).click();
  await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
  await page.getByRole("button", { name: "Patient Left, Normal / Clear" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Lungs Clear B\/L/)).toBeVisible();
});

test("readiness checks for Albuterol, Aspirin allergy, Glucose, Epi, Naloxone, and CPAP", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Add CHF in PMH, ASA allergy, BP 90/126, BG 48
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "PMH" }).click();
  await page.locator("[data-field=query]").fill("Heart failure");
  await page.locator("#suggest-pmh button").first().click();
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.getByRole("tab", { name: /Allergies/ }).click();
  await page.locator("[data-field=allergyQuery]").fill("Aspirin");
  await page.locator("#suggest-allergies button").first().click();
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "Vitals" }).click();
  await page.getByRole("button", { name: "BP", exact: true }).click();
  await tapDigits(page, "90");
  await page.getByRole("button", { name: "Next" }).click();
  await tapDigits(page, "126");
  await page.getByRole("button", { name: "Save" }).click();

  await page.getByRole("button", { name: "Glucose" }).click();
  await tapDigits(page, "48");
  await page.getByRole("button", { name: "Save" }).click();

  // Check Respiratory Asthma: Albuterol HOLD / CMD (DBP 126 > 120 + CHF)
  await page.getByRole("button", { name: "Protocols" }).click();
  await page.getByRole("button", { name: "Respiratory", exact: true }).click();
  await page.locator(".var-row").getByRole("button", { name: "Asthma", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Albuterol" })).toContainText("HOLD / CMD");

  // Check CPAP -> HOLD (SBP 90 < 100)
  await page.locator(".var-row").getByRole("button", { name: "CPAP", exact: true }).click();
  await expect(page.locator(".proto-int-bar")).toContainText("HOLD");

  // Check ACS Aspirin -> HOLD (ASA allergy)
  await page.getByRole("button", { name: "Back to Home" }).click();
  await page.getByRole("button", { name: "Cardiac", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Aspirin" })).toContainText("HOLD");

  // Check Hypoglycemia Oral Glucose -> BG < 60
  await page.getByRole("button", { name: "Back to Home" }).click();
  await page.getByRole("button", { name: "Altered", exact: true }).click();
  await page.locator(".var-row").getByRole("button", { name: "Hypoglycemia", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Oral glucose" })).toContainText("BG < 60");

  // Check Anaphylaxis Epi -> Adult, then log 1 dose -> REPEAT: CMD
  await page.getByRole("button", { name: "Back to Home" }).click();
  await page.getByRole("button", { name: "Allergic", exact: true }).click();
  await page.locator(".var-row").getByRole("button", { name: "Anaphylaxis", exact: true }).click();
  const epiRow = page.locator(".med-row", { hasText: "Epinephrine" });
  await expect(epiRow).toContainText("ADULT");
  await epiRow.getByRole("button", { name: "Log" }).click();
  await page.getByRole("button", { name: "Log Epipen" }).click();
  await expect(epiRow).toContainText("REPEAT: CMD");

  // Check Overdose Naloxone -> 2/2 LEFT
  await page.getByRole("button", { name: "Back to Home" }).click();
  await page.getByRole("button", { name: "Psych & OD", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Naloxone" })).toContainText("2/2 LEFT");
});

test("CDC ranges for vitals/ages vs NJ thresholds for medication readiness", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // 15-year-old: NJ protocol band is Adult (>= 13), CDC vital band is Adolescent (12-17 yr)
  const dobYear15 = String(new Date().getFullYear() - 15);
  await openPatient(page);
  await enterDob(page, "01", "15", dobYear15);
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Vitals" }).click();

  // CDC elevated BP 122/72 shows concise single-line CDC status without truncation
  await page.getByRole("button", { name: "BP", exact: true }).click();
  await tapDigits(page, "122");
  await tapDigits(page, "72");
  await expect(page.locator(".pad-status-slot")).toContainText("ELEVATED");
  await expect(page.locator(".pad-status-slot")).toContainText("CDC elevated BP: 120–129 / < 80 mmHg");
  await expect(page.locator(".pad-status-slot")).not.toContainText("NJ book");
  await page.getByRole("button", { name: "Save" }).click();

  // Glucose 65: CDC vital flag is LOW (< 70), while NJ Oral Glucose intervention uses < 60 threshold
  await page.getByRole("button", { name: "Glucose" }).click();
  await tapDigits(page, "65");
  await expect(page.locator(".pad-status-slot")).toContainText("LOW");
  await expect(page.locator(".pad-status-slot")).toContainText("CDC low blood sugar: under 70 mg/dL");
  await page.getByRole("button", { name: "Save" }).click();

  await page.getByRole("button", { name: "Protocols" }).click();
  await page.getByRole("button", { name: "Altered", exact: true }).click();
  await page.locator(".var-row").getByRole("button", { name: "Hypoglycemia", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Oral glucose" })).toContainText("BG 65");
  await page.locator(".med-row", { hasText: "Oral glucose" }).getByRole("button", { name: "Log" }).click();
  await expect(page.getByText(/Glucose 65 \(>= 60\)/)).toBeVisible();
});

test("dark mode status pills use high-contrast text and never wrap legacy flags", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 402, height: 874 } });
  const page = await context.newPage();
  await page.goto("./");
  await page.evaluate(() => {
    localStorage.setItem("pocket-pro-call-v1", JSON.stringify({
      firstName: "Roger",
      lastName: "Mitchell",
      dob: "1990-05-04",
      cc: "Test",
      hpi: "",
      vitals: [
        { id: "v1", time: "06:36", kind: "hr", value: 60, flag: "NORMAL", status: "normal" },
        { id: "v2", time: "06:37", kind: "glucose", value: 103, flag: "NOT AN NJ EMERGENCY THRESHOLD", status: "normal" },
        { id: "v3", time: "06:38", kind: "lungs", left: "Wheezes", right: "Wheezes", flag: "ABNORMAL", status: "warn" },
      ],
      pmh: [],
      medications: [],
      allergies: [],
      interventions: [],
    }));
  });
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();
  await page.getByRole("button", { name: "Handoff" }).click();

  const pills = await page.locator(".handoff-table .vital-flag-pill").evaluateAll((els) =>
    els.map((el) => {
      const cs = getComputedStyle(el);
      return { text: el.textContent, color: cs.color, bg: cs.backgroundColor, whiteSpace: cs.whiteSpace, height: el.getBoundingClientRect().height };
    })
  );
  expect(pills.map((p) => p.text)).toEqual(["NORMAL", "NORMAL", "ABNORMAL"]);
  expect(pills[0].color).toBe("rgb(5, 46, 22)");
  expect(pills[0].bg).toBe("rgb(34, 197, 94)");
  expect(pills[2].color).toBe("rgb(39, 14, 2)");
  expect(pills[2].bg).toBe("rgb(251, 146, 60)");
  for (const p of pills) {
    expect(p.whiteSpace).toBe("nowrap");
    expect(p.height).toBeLessThan(28);
  }
  await context.close();
});

test("PDF print layout uses compact SAMPLE header, side-by-side 50% tables, and overnight order", async ({ page }) => {
  await page.goto("./");
  const html = await page.evaluate(async () => {
    const mod = await import("./js/report.js");
    const call = {
      firstName: "Roger",
      lastName: "Mitchell",
      dob: "1990-05-04",
      cc: "Chest pain",
      hpi: "Started 20 min ago",
      allergies: ["Bee sting"],
      medications: ["Aspirin"],
      pmh: ["Hypertension"],
      vitals: [
        { id: "a", time: "00:05", kind: "hr", value: 80, flag: "NORMAL", range: "Adult normal HR" },
        { id: "b", time: "23:59", kind: "bp", sbp: 120, dbp: 80, flag: "HIGH", range: "CDC Stage 1" },
      ],
      interventions: [
        { id: "c", time: "00:06", label: "Aspirin", detail: "4 × 81 mg tablets (324 mg)" },
        { id: "d", time: "23:59", label: "Nasal cannula", detail: "4 L/min" },
      ],
    };
    return mod.printHtml(call);
  });
  expect(html).toMatch(/<h1>Call Handoff Notes @ \d{2}:\d{2}<\/h1>/);
  expect(html).not.toContain("Pocket Pro");
  expect(html).not.toContain("—");
  expect(html).toContain("<p><strong>HPI:</strong> Started 20 min ago</p>");
  expect(html).toContain("<p><strong>Allergies:</strong> Bee sting</p>");
  expect(html).toContain("<p><strong>Medications:</strong> Aspirin</p>");
  expect(html).toContain("<p><strong>Past Medical History:</strong> Hypertension</p>");
  expect(html.indexOf("Allergies:")).toBeLessThan(html.indexOf("Medications:"));
  expect(html.indexOf("Medications:")).toBeLessThan(html.indexOf("Past Medical History:"));
  expect(html).toContain('class="print-split"');
  expect(html).not.toContain("Adult normal HR");
  expect(html).not.toContain("CDC Stage 1");
  expect(html).not.toContain("<th>Status</th>");
  expect(html.indexOf("23:59")).toBeLessThan(html.indexOf("00:05"));
  expect(html.lastIndexOf("23:59")).toBeLessThan(html.lastIndexOf("00:06"));
});

test("QR call handoff: Call Hub 25% Scan QR button, full-screen QR share, and offline import", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: /Call/i }).click();

  // Empty call shows Tap to add patient (75%) + Scan QR (25%)
  const patientBtn = page.locator(".patient-card");
  const scanBtn = page.locator(".scan-qr-btn");
  await expect(patientBtn).toBeVisible();
  await expect(scanBtn).toBeVisible();
  const [pBox, sBox] = await Promise.all([patientBtn.boundingBox(), scanBtn.boundingBox()]);
  expect(pBox && sBox).toBeTruthy();
  const ratio = sBox.width / (pBox.width + sBox.width);
  expect(ratio).toBeGreaterThan(0.2);
  expect(ratio).toBeLessThan(0.32);

  // Also check 360x640 compact viewport has no overflow
  await page.setViewportSize({ width: 360, height: 640 });
  const hasOverflow360 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(hasOverflow360).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });

  // Entering any data hides Scan QR; clearing restores it
  await patientBtn.click();
  await page.locator('[data-field="firstName"]').fill("Alex");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(scanBtn).toHaveCount(0);

  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Yes, clear everything" }).click();
  await expect(page.locator(".scan-qr-btn")).toBeVisible();

  // Populate call data and open Handoff & Print -> Share (full-screen QR)
  await page.locator(".patient-card").click();
  await page.locator('[data-field="firstName"]').fill("Roger");
  await page.locator('[data-field="lastName"]').fill("Mitchell");
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "CC + HPI" }).click();
  await page.locator('[data-field="cc"]').fill("Shortness of breath");
  await page.locator('[data-field="hpi"]').fill("Started 15 min ago");
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "PMH" }).click();
  await page.locator("[data-field=query]").fill("Asthma");
  await page.locator("#suggest-pmh button").first().click();
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.getByRole("tab", { name: /Allergies/ }).click();
  await page.locator("[data-field=allergyQuery]").fill("Penicillin");
  await page.locator("#suggest-allergies button").first().click();
  await page.getByRole("button", { name: "Back" }).click();

  await page.getByRole("button", { name: "Handoff" }).click();
  await page.getByRole("button", { name: "Share QR" }).click();

  await expect(page.locator(".qr-frame svg.qr-svg")).toBeVisible();
  await expect(page.getByRole("button", { name: "Share Text" })).toBeVisible();
  const hasQrOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(hasQrOverflow).toBe(false);

  // Closing QR screen leaves Handoff & Print intact without persisting QR image
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".qr-frame")).toHaveCount(0);

  // Encode/decode unit round-trip including expired token rejection and SVG -> jsQR decode
  const roundTrip = await page.evaluate(async () => {
    const qrMod = await import("./js/handoff_qr.js");
    const bundleRes = await fetch("./content/bundle.json");
    const vitalsRef = (await bundleRes.json()).vitals;
    const sampleCall = {
      firstName: "Roger",
      lastName: "Mitchell",
      dob: "1990-05-04",
      cc: "Chest pain",
      hpi: "Started at rest",
      allergies: ["Bee sting"],
      medications: ["Aspirin"],
      pmh: ["Hypertension"],
      vitals: [{ id: "v1", time: "23:55", kind: "hr", value: 84, flag: "NORMAL", status: "normal" }],
      interventions: [{ id: "i1", time: "23:56", label: "Nasal cannula", detail: "4 L/min" }],
    };
    const encoded = await qrMod.encodeCallQrPayload(sampleCall);
    const decoded = await qrMod.decodeCallQrPayload(encoded.text, vitalsRef);

    // Render SVG to canvas and verify offline jsQR pixel decode succeeds
    const svgText = qrMod.qrSvg(encoded.text);
    const blob = new Blob([svgText], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 420;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 10, 10, 400, 400);
    URL.revokeObjectURL(url);
    const imageDecoded = qrMod.decodeImageDataQr(ctx.getImageData(0, 0, canvas.width, canvas.height));

    // Expired payload rejection
    let expiredErr = "";
    try {
      const expJson = JSON.stringify({ v: 1, exp: Date.now() - 10000, c: "Expired" });
      const expBytes = new TextEncoder().encode(expJson);
      let bin = "";
      for (let i = 0; i < expBytes.length; i += 1) bin += String.fromCharCode(expBytes[i]);
      const expToken = "u." + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      await qrMod.decodeCallQrPayload(`PP1:${expToken}`, vitalsRef);
    } catch (e) {
      expiredErr = String(e.message || e);
    }

    return { encoded, decoded, imageDecoded, expiredErr };
  });

  expect(roundTrip.decoded.call.firstName).toBe("Roger");
  expect(roundTrip.decoded.call.vitals[0].flag).toBe("NORMAL");
  expect(roundTrip.imageDecoded).toBe(roundTrip.encoded.text);
  expect(roundTrip.expiredErr).toMatch(/expired/i);

  // Clear call, open Scan QR -> Paste Code -> Load -> Load Call Data
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Clear" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Yes, clear everything" }).click();
  await page.locator(".scan-qr-btn").click();
  await page.getByRole("button", { name: "Paste Code" }).click();
  await page.locator("#qrPaste").fill(roundTrip.encoded.text);
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.getByRole("button", { name: "Load Call Data" })).toBeVisible();
  await page.getByRole("button", { name: "Load Call Data" }).click();
  await expect(page.locator(".patient-card")).toContainText("Roger Mitchell");

  // Also test #handoff= hash auto-import on boot and immediate URL hash cleanup
  await page.goto(`./#handoff=${encodeURIComponent(roundTrip.encoded.token)}`);
  await expect(page.getByRole("button", { name: "Load Call Data" })).toBeVisible();
  const currentHash = await page.evaluate(() => window.location.hash);
  expect(currentHash).toBe("");
  await page.getByRole("button", { name: "Load Call Data" }).click();
  await expect(page.locator(".patient-card")).toContainText("Roger Mitchell");
});

test("foldable and landscape tablet split view renders Protocols left, Call right, and hides bottom nav", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 820 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  const refPane = page.locator('[data-pane="ref"]');
  const callPane = page.locator('[data-pane="call"]');
  await expect(refPane).toBeVisible();
  await expect(callPane).toBeVisible();
  await expect(page.locator(".bottom-nav")).toHaveCount(0);

  // Left pane is Protocols, right pane is Call Notes
  const [refBox, callBox] = await Promise.all([refPane.boundingBox(), callPane.boundingBox()]);
  expect(refBox && callBox).toBeTruthy();
  expect(refBox.x + refBox.width).toBeLessThanOrEqual(callBox.x + 1);
  await expect(refPane.getByRole("button", { name: "Cardiac" })).toBeVisible();
  await expect(callPane.getByText("Tap to add patient")).toBeVisible();

  const assertBothPanesFit = async () => {
    const m = await page.evaluate(() => {
      const root = document.documentElement;
      const rStage = document.querySelector('[data-pane="ref"] .stage');
      const cStage = document.querySelector('[data-pane="call"] .stage');
      return {
        docY: root.scrollHeight - root.clientHeight,
        docX: root.scrollWidth - root.clientWidth,
        refY: rStage && !rStage.classList.contains("scrollable") ? rStage.scrollHeight - rStage.clientHeight : 0,
        callY: cStage && !cStage.classList.contains("scrollable") ? cStage.scrollHeight - cStage.clientHeight : 0,
      };
    });
    expect(m.docY, JSON.stringify(m)).toBeLessThanOrEqual(1);
    expect(m.docX, JSON.stringify(m)).toBeLessThanOrEqual(1);
    expect(m.refY, JSON.stringify(m)).toBeLessThanOrEqual(1);
    expect(m.callY, JSON.stringify(m)).toBeLessThanOrEqual(1);
  };
  await assertBothPanesFit();

  // Left pane opens Cardiac while right pane stays Call Hub; right pane logs BP 124/78 -> updates left readiness
  await refPane.getByRole("button", { name: "Cardiac", exact: true }).click();
  await expect(refPane.locator(".med-row", { hasText: "Nitroglycerin" })).toContainText("NEED BP");
  await callPane.getByRole("button", { name: "Vitals" }).click();
  await callPane.getByRole("button", { name: "BP", exact: true }).click();
  for (const k of "124") await callPane.getByRole("button", { name: k, exact: true }).click();
  for (const k of "78") await callPane.getByRole("button", { name: k, exact: true }).click();
  await callPane.getByRole("button", { name: "Save" }).click();
  await expect(refPane.locator(".med-row", { hasText: "Nitroglycerin" })).toContainText("OK");
  await assertBothPanesFit();

  // Tapping Log on left protocol opens Log Own Nitro on the right pane while keeping Cardiac on the left
  await refPane.locator(".med-row", { hasText: "Nitroglycerin" }).getByRole("button", { name: "Log" }).click();
  await expect(refPane.locator(".med-row", { hasText: "Nitroglycerin" })).toBeVisible();
  await expect(callPane.getByRole("button", { name: "Log Own Nitro" })).toBeVisible();
  await callPane.getByRole("button", { name: "Log Own Nitro" }).click();
  await expect(callPane.getByText(/BP 124\/78/)).toBeVisible();

  // Also test landscape tablet (1024x768) fits cleanly
  await page.setViewportSize({ width: 1024, height: 768 });
  await assertBothPanesFit();
  await expect(page.locator(".bottom-nav")).toHaveCount(0);

  // Refolding back to phone width (390x844) restores single pane + bottom nav
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".split-panes")).toHaveCount(0);
  await expect(page.locator(".bottom-nav")).toBeVisible();
});

test("NJ EMT line-art badge renders on home screen and PWA icon assets resolve", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  const logo = page.locator(".brand-logo");
  await expect(logo).toBeVisible();
  const loaded = await logo.evaluate((img) => img.complete && img.naturalWidth > 0);
  expect(loaded).toBe(true);

  const assetChecks = await page.evaluate(async () => {
    const manifest = await (await fetch("./manifest.webmanifest")).json();
    const urls = [
      "./media/icon.svg",
      "./media/apple-touch-icon.png",
      ...manifest.icons.map((i) => i.src),
    ];
    const statuses = [];
    for (const u of urls) {
      const res = await fetch(u);
      statuses.push({ url: u, status: res.status });
    }
    return { manifest, statuses };
  });

  expect(assetChecks.manifest.icons.map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
  for (const s of assetChecks.statuses) expect(s.status).toBe(200);
});

test("debounced non-destructive typeahead, Meds/Allergies tabs, PMH condition chips, backspace, No Sleep, and iOS standalone print", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // Check unified readiness pill NEED BG on Hypoglycemia when no BG logged
  await page.getByRole("button", { name: "Altered", exact: true }).click();
  await page.locator(".var-row").getByRole("button", { name: "Hypoglycemia", exact: true }).click();
  await expect(page.locator(".med-row", { hasText: "Oral glucose" })).toContainText("NEED BG");

  // Call Hub unified empty hints + Handoff label + No Sleep label when wake toggled
  await page.getByRole("button", { name: "Call" }).click();
  await expect(page.getByText("Complaint & onset")).toBeVisible();
  await expect(page.getByText("HR, BP, SpO2, RR...")).toBeVisible();
  await expect(page.getByText("Medical history")).toBeVisible();
  await expect(page.getByText("Meds & allergies", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Handoff" })).toBeVisible();

  // Patient DOB single-digit Backspace (1989 -> 198 -> 0 => 1/15/1980)
  await page.locator(".patient-card").click();
  await page.getByRole("button", { name: /Month/ }).click();
  await tapDigits(page, "01151989");
  await page.getByRole("button", { name: "Erase digit" }).click();
  await tapDigits(page, "0");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("1/15/1980")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();

  // Non-destructive debounced search preserves <input> DOM node identity and positions Allergies above keyboard
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await page.getByRole("tab", { name: /Allergies/ }).click();
  const allergyInput = page.locator("#allergyQuery");
  await page.evaluate(() => { window.__allergyEl = document.getElementById("allergyQuery"); });
  await allergyInput.type("penic", { delay: 20 });
  // Immediately after keystroke before 160ms debounce, input element stays identical
  const sameEl = await page.evaluate(() => document.getElementById("allergyQuery") === window.__allergyEl);
  expect(sameEl).toBe(true);
  await expect(page.locator("#suggest-allergies button", { hasText: /Penicillin/i }).first()).toBeVisible();
  const inputBox = await allergyInput.boundingBox();
  const suggBox = await page.locator("#suggest-allergies").boundingBox();
  expect(inputBox.y).toBeLessThan(200);
  expect(suggBox.y + suggBox.height).toBeLessThan(430);
  await page.locator("#suggest-allergies button", { hasText: '+ Add “penic”' }).click();
  await page.getByRole("button", { name: "Back" }).click();

  // PMH split chip opens Condition Quick Reference
  await page.getByRole("button", { name: "PMH" }).click();
  await page.locator("#query").fill("Asthma");
  await page.locator("#suggest-pmh button", { hasText: "Asthma" }).first().click();
  await page.locator(".med-chip-group .chip-main", { hasText: "Asthma" }).click();
  await expect(page.getByRole("heading", { name: "Asthma" })).toBeVisible();
  await page.getByRole("button", { name: "Call" }).click();

  // Verify printDocumentHtml and iOS standalone window.open path
  await page.getByRole("button", { name: "Handoff" }).click();
  const openedUrl = await page.evaluate(() => {
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", configurable: true });
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    let captured = "";
    window.open = (url) => { captured = url; return {}; };
    document.querySelector('[data-act="printnow"]').click();
    return captured;
  });
  expect(openedUrl.startsWith("blob:")).toBe(true);
  await expect(page.locator("#handoff-status")).toContainText("Opened printable sheet");
});

test("scrollable call lists without pagination, alphabetical home meds, and HPI hint on CC + HPI tile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.evaluate(() => {
    const call = {
      firstName: "Jane",
      lastName: "Doe",
      dob: "1980-01-15",
      cc: "Chest pain",
      hpi: "",
      pmh: ["Asthma", "Diabetes", "Hypertension", "COPD", "Atrial fibrillation", "Heart failure", "Stroke", "CAD"],
      medications: ["Vyvanse (lisdexamfetamine)"],
      allergies: ["Penicillin", "Sulfa", "Aspirin", "Codeine", "Latex", "Shellfish", "Contrast"],
      vitals: [
        { id: "v1", time: "10:01", kind: "hr", value: 80, flag: "NORMAL", status: "normal" },
        { id: "v2", time: "10:02", kind: "bp", sbp: 120, dbp: 78, flag: "NORMAL", status: "normal" },
        { id: "v3", time: "10:03", kind: "spo2", value: 98, flag: "NORMAL", status: "normal" },
        { id: "v4", time: "10:04", kind: "rr", value: 16, flag: "NORMAL", status: "normal" },
      ],
      interventions: [
        { id: "i1", time: "10:01", label: "Nasal cannula", short: "Nasal", detail: "4 L/min" },
        { id: "i2", time: "10:02", label: "Aspirin", short: "Aspirin", detail: "324 mg" },
        { id: "i3", time: "10:03", label: "Own nitroglycerin", short: "Own Nitro", detail: "0.4 mg SL" },
      ],
    };
    localStorage.setItem("pocket-pro-call-v1", JSON.stringify(call));
  });
  await page.reload();
  await page.getByRole("button", { name: "Call" }).click();

  // Only CC entered -> Patient tile shows CC, CC + HPI tile shows "CC entered · Add HPI"
  await expect(page.locator(".patient-card")).toContainText("Chest pain");
  await expect(page.locator('[data-name="complaint"] .hint')).toHaveText("CC entered · Add HPI");

  // Enter HPI -> CC + HPI tile displays concise HPI while Patient tile keeps CC
  await page.locator('[data-name="complaint"]').click();
  await page.locator('[data-field="hpi"]').fill("Substernal pressure x20 min");
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.locator(".patient-card")).toContainText("Chest pain");
  await expect(page.locator('[data-name="complaint"] .hint')).toHaveText("Substernal pressure x20 min");

  // Vitals renders all 4 minute groups cleanly with no pagination
  await page.getByRole("button", { name: "Vitals" }).click();
  await expect(page.locator(".pager")).toHaveCount(0);
  await expect(page.locator(".vital-group")).toHaveCount(4);
  await page.getByRole("button", { name: "Back" }).click();

  // PMH renders all 8 chips cleanly with no pagination
  await page.getByRole("button", { name: "PMH" }).click();
  await expect(page.locator(".pager")).toHaveCount(0);
  await expect(page.locator(".chips-scroll .med-chip-group")).toHaveCount(8);
  await page.getByRole("button", { name: "Back" }).click();

  // Meds & Allergies renders all items with no pagination AND sorts meds alphabetically
  await page.getByRole("button", { name: "Meds & Allergies" }).click();
  await expect(page.locator(".pager")).toHaveCount(0);
  for (const q of ["aspirin", "metopr", "atorvast"]) {
    await page.locator("#medQuery").fill(q);
    await page.locator("#suggest-medications button").first().click();
  }
  const medOrder = await page.locator(".meds-scroll .chip-main").allInnerTexts();
  const expectedSorted = [...medOrder].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  expect(medOrder).toEqual(expectedSorted);
  await expect(page.locator(".meds-scroll .chip-main")).toHaveCount(4);

  await page.getByRole("tab", { name: /Allergies/ }).click();
  await expect(page.locator(".pager")).toHaveCount(0);
  await expect(page.locator(".meds-scroll .chip")).toHaveCount(7);
  await page.getByRole("button", { name: "Back" }).click();

  // Interventions renders all 3 minute groups cleanly with no pagination
  await page.getByRole("button", { name: /Interventions/ }).click();
  await expect(page.locator(".pager")).toHaveCount(0);
  await expect(page.locator(".vital-group")).toHaveCount(3);
});
