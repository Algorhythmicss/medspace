import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { db } from "../src/lib/db";
import { createSessionValue } from "../src/lib/auth";
import { viewFor } from "../src/lib/queue-portal";
import { boardVersion, cleanCode, formatCode } from "../src/lib/queue-model";
import { second, reset } from "./invite-fixtures";

// Runs the built Next application on loopback only. The Google/Supabase
// test double lives here, outside the app and outside every deployed route.
const base = "http://127.0.0.1:3457",
  secondary = "http://127.0.0.1:3459",
  auth = "http://127.0.0.1:3458";
assert.equal(process.env.MEDSPACE_SITE_URL, base);
assert.equal(process.env.MEDSPACE_SUPABASE_URL, auth);
const folder = resolve(
  process.env.MEDSPACE_INVITE_TEST_OUTPUT ?? "../tmp/invite-queue-browser",
);
const apps: ChildProcess[] = [];
const browsers: Array<{ close: () => Promise<void> }> = [];
let checks = 0;
const errors: string[] = [];
const debugScreens: Array<() => Promise<void>> = [];
const pass = (s: string) => {
  checks++;
  console.log("PASS", s);
};
const challenge = new Map<string, string>();
let subject = randomUUID();
let exchanges = 0;
const identity = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", auth);
  if (
    url.pathname === "/auth/v1/authorize" &&
    url.searchParams.get("provider") === "google" &&
    url.searchParams.get("redirect_to") === base + "/auth/callback" &&
    url.searchParams.has("code_challenge")
  ) {
    const code = randomUUID();
    challenge.set(code, url.searchParams.get("code_challenge")!);
    res.writeHead(302, { Location: base + "/auth/callback?code=" + code });
    res.end();
    return;
  }
  if (
    url.pathname === "/auth/v1/token" &&
    url.searchParams.get("grant_type") === "pkce"
  ) {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const data = JSON.parse(raw);
    if (
      !data.code_verifier ||
      createHash("sha256").update(data.code_verifier).digest("base64url") !==
        challenge.get(data.auth_code)
    ) {
      res.writeHead(400);
      res.end();
      return;
    }
    challenge.delete(data.auth_code);
    exchanges++;
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        access_token: "synthetic-" + randomUUID(),
        refresh_token: randomUUID(),
        expires_in: 3600,
        expires_at: expiry,
        token_type: "bearer",
        user: {
          id: subject,
          email: "synthetic@example.invalid",
          app_metadata: { provider: "google" },
          user_metadata: {},
          aud: "authenticated",
        },
      }),
    );
    return;
  }
  if (url.pathname === "/auth/v1/logout") {
    res.writeHead(204);
    res.end();
    return;
  }
  res.writeHead(404);
  res.end();
});

async function serve(origin: string, extra: Record<string, string>) {
  const port = new URL(origin).port;
  const app = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port],
    {
      env: {
        ...process.env,
        NODE_ENV: "production",
        MEDSPACE_SITE_URL: origin,
        MEDSPACE_PUBLIC_DEMO_ACCESS: "false",
        ...extra,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  apps.push(app);
  let ready = false;
  app.stdout.on("data", (chunk) => {
    if (String(chunk).includes("Ready in")) ready = true;
  });
  app.stderr.on("data", (chunk) => {
    const line = String(chunk);
    if (
      !line.includes("DeprecationWarning") &&
      !line.includes("trace-deprecation")
    )
      console.error("Next server warning", line.slice(0, 180));
  });
  for (let n = 0; n < 100; n++) {
    if (app.exitCode !== null)
      throw Error("Local test server exited. Check ports and build.");
    if (ready && (await fetch(origin + "/welcome")).ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Local test server did not start");
}

async function test() {
  await mkdir(folder, { recursive: true });
  await reset(db);
  await reset(second);
  await db.clinic.update({
    where: { id: "clinic" },
    data: {
      clinicName: "Neem Family Clinic",
      doctorName: "Dr Meera Rao",
      address: "Civil Lines, Kanpur",
      phone: "9876543201",
    },
  });
  await second.clinic.update({
    where: { id: "clinic" },
    data: {
      clinicName: "Willow Clinic",
      doctorName: "Dr Isha Shah",
      address: "Swaroop Nagar, Kanpur",
    },
  });
  identity.listen(3458, "127.0.0.1");
  await once(identity, "listening");
  const secondSecret = randomBytes(48).toString("hex");
  await Promise.all([
    serve(base, {}),
    serve(secondary, {
      DATABASE_URL: process.env.SECOND_CLINIC_URL!,
      MEDSPACE_QUEUE_PORTAL_URL: base,
      MEDSPACE_QUEUE_KEY: "CITY",
      MEDSPACE_SESSION_SECRET: secondSecret,
      MEDSPACE_QUEUE_SATELLITES: "{}",
    }),
  ]);
  const doctor = await createSessionValue("doctor"),
    staff = await createSessionValue("staff");
  const old = process.env.MEDSPACE_SESSION_SECRET;
  process.env.MEDSPACE_SESSION_SECRET = secondSecret;
  const cityDoctor = await createSessionValue("doctor");
  const cityStaff = await createSessionValue("staff");
  process.env.MEDSPACE_SESSION_SECRET = old;
  async function post(
    origin: string,
    path: string,
    cookie: string,
    body: object,
  ) {
    return fetch(origin + path, {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }
  const city = await post(
    secondary,
    "/api/live",
    "medspace_session=" + cityDoctor,
    {
      kind: "hours",
      commandId: randomUUID(),
      queueRevision: 0,
      openMinute: 0,
      closeMinute: 1439,
      weekdays: "0123456",
      capacity: 20,
      online: true,
      averageMinutes: 8,
    },
  );
  assert.equal(city.status, 200);
  const cityInvite = (await city.json()).snapshot.invite;
  assert(cityInvite.url.startsWith(base + "/welcome/queue#CITY"));
  assert.equal(
    (await post(base, "/api/live/lookup", "", { publicId: "MS0000" })).status,
    403,
  );
  assert.equal(
    (
      await post(base, "/api/live/portal", "medspace_staff=" + staff, {
        kind: "book",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await post(secondary, "/api/live/portal", "medspace_staff=" + cityStaff, {
        kind: "book",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await post(secondary, "/api/live/lookup", "medspace_staff=" + staff, {
        publicId: "MS0000",
      })
    ).status,
    403,
  );
  pass(
    "isolated staff roles, hub-only patient login and unauthorized scans fail closed across installations",
  );

  const { chromium } = await import(
    process.env.MEDSPACE_PLAYWRIGHT_MODULE || "playwright"
  );
  const launch = {
    headless: true,
    executablePath:
      process.env.MEDSPACE_CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  };
  const browser = await chromium.launch(launch);
  browsers.push(browser);
  async function screen(role: "staff" | "doctor" | "patient", width: number) {
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      timezoneId: "Asia/Kolkata",
    });
    if (role !== "patient")
      await ctx.addCookies([
        {
          name: role === "doctor" ? "medspace_session" : "medspace_staff",
          value: role === "doctor" ? doctor : staff,
          url: base,
        },
      ]);
    const page = await ctx.newPage();
    debugScreens.push(async () => {
      await page.screenshot({
        path: resolve(folder, role + "-debug.png"),
        fullPage: true,
      });
    });
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e: Error) => errors.push(e.message.slice(0, 180)));
    page.on("response", (r: { status(): number; url(): string }) => {
      if (r.status() >= 500)
        errors.push("HTTP " + r.status() + " " + new URL(r.url()).pathname);
    });
    return page;
  }
  const dr = await screen("doctor", 1440),
    desk = await screen("staff", 390),
    patient = await screen("patient", 390);
  const btn = (name: string) => ({ name, exact: true });
  await Promise.all([
    dr.goto(base + "/setup"),
    desk.goto(base + "/queue"),
    patient.goto(base + "/welcome/patient"),
  ]);
  await dr.getByLabel("Average minutes per consultation").fill("10");
  await dr.getByRole("button", btn("Save clinic")).click();
  await dr.waitForURL(base + "/patients/import");
  const seeded = await db.clinicLiveSettings.findUniqueOrThrow({
    where: { id: "clinic" },
  });
  assert.equal(seeded.averageMinutes, 10);
  assert.equal(seeded.online, false);
  assert(seeded.inviteCode);
  await dr.goto(base);
  await dr
    .getByText(/Booking hours/)
    .first()
    .click();
  pass(
    "clinic setup seeds timing and a private invite, with online booking disabled until explicitly enabled",
  );
  await dr.getByLabel("Opens", { exact: true }).fill("08:30");
  await dr.getByLabel("Closes", { exact: true }).fill("23:59");
  await dr.getByLabel("Sun", { exact: true }).check({ force: true });
  await dr.getByLabel("Allow online booking").check();
  await dr.screenshot({
    path: resolve(folder, "schedule.png"),
    fullPage: true,
  });
  await dr.getByRole("button", btn("Save booking settings")).click();
  await dr.getByText("Booking settings saved.", { exact: true }).waitFor();
  await dr
    .getByText(/Booking hours/)
    .first()
    .click();
  await dr.getByText("Invite patients", { exact: true }).click();
  const url = await dr.getByLabel("Clinic invite link").inputValue();
  assert(url.startsWith(base + "/welcome/queue#HOME"));
  await dr.waitForFunction(
    () => (document.querySelector("canvas")?.width ?? 300) < 300,
  );
  const inviteImage = await dr
    .getByRole("img", btn("Clinic invitation QR"))
    .screenshot();
  await writeFile(resolve(folder, "invite.png"), inviteImage);
  await dr.getByText("Invite patients", { exact: true }).click();
  assert.equal(await dr.getByRole("button", btn("Scan patient QR")).count(), 0);
  await dr.getByText("Check in a patient", { exact: true }).click();
  await dr.getByRole("button", btn("Scan patient QR")).waitFor();
  await dr.getByText("Check in a patient", { exact: true }).click();
  await desk.getByRole("button", btn("Scan patient QR")).waitFor();
  await patient.getByRole("heading", btn("My clinics & care plan")).waitFor();
  await patient.getByRole("button", btn("Scan clinic QR")).waitFor();
  await patient
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "invite.png",
      mimeType: "image/png",
      buffer: inviteImage,
    });
  await patient.getByText("Your clinic invite", { exact: true }).waitFor();
  assert(!patient.url().includes("#"));
  pass(
    "the patient home scanner accepts a clinic QR before Google sign-in and strips the fragment",
  );
  pass(
    "doctor publishes a private invite and schedule, scanner is prominent on desk and tucked away on doctor",
  );
  await patient.reload();
  await patient.getByText("Your clinic invite", { exact: true }).waitFor();
  assert(!patient.url().includes("#"));
  await patient.screenshot({
    path: resolve(folder, "start.png"),
    fullPage: true,
  });
  // A slow preview must not let a second pasted code silently change the
  // destination of the profile shown on the confirmation screen.
  let allowPreview!: () => void;
  const gate = new Promise<void>((resolve) => {
    allowPreview = resolve;
  });
  await patient.route(
    "**/api/live/portal",
    async (route: { continue: () => Promise<void> }) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  await patient.getByRole("button", btn("Continue with Google")).click();
  await patient.getByRole("button", btn("Finding clinic…")).waitFor();
  assert.equal(exchanges, 1);
  assert.equal(
    await patient.getByLabel("Clinic code or link").inputValue(),
    new URL(url).hash.slice(1),
  );
  const codeInput = patient.getByLabel("Clinic code or link");
  const editable = await codeInput.isEditable();
  if (editable) await codeInput.fill(cityInvite.code);
  allowPreview();
  await patient.getByLabel("Your full name").fill("Anaya Sen");
  await patient.getByLabel("Mobile number").fill("9876543210");
  await patient.screenshot({
    path: resolve(folder, "join.png"),
    fullPage: true,
  });
  await patient.getByText("Neem Family Clinic", { exact: true }).waitFor();
  let releaseBoard!: () => void;
  const loadingBoard = new Promise<void>((resolve) => {
    releaseBoard = resolve;
  });
  await patient.route(
    "**/api/live/portal?clinic=HOME",
    async (route: { continue: () => Promise<void> }) => {
      await loadingBoard;
      await route.continue();
    },
    { times: 1 },
  );
  const confirmed = patient.waitForResponse(
    (response: {
      url: () => string;
      request: () => { method: () => string };
    }) =>
      response.url() === base + "/api/live/portal" &&
      response.request().method() === "POST",
  );
  await patient.getByRole("button", btn("Join clinic")).click();
  assert.equal((await confirmed).status(), 200);
  const linked = await db.queueConnection.findMany({
    select: { clinicKey: true },
  });
  assert.deepEqual(
    linked,
    [{ clinicKey: "HOME" }],
    "Only the clinic seen in preview receives the patient profile",
  );
  assert.equal(await second.queueMember.count(), 0);
  assert.equal(editable, false, "Invite is locked until the preview finishes");
  await patient.getByText("Loading queue…", { exact: true }).waitFor();
  assert.equal(
    await patient.getByRole("button", btn("Book for today")).count(),
    0,
  );
  releaseBoard();
  await patient.getByRole("button", btn("Book for today")).waitFor();
  pass(
    "slow board shows a visible busy state until authoritative availability arrives",
  );
  pass(
    "slow invite lookup cannot change which clinic receives the confirmed profile",
  );
  await patient.getByRole("button", btn("My ID")).click();
  await patient.waitForFunction(
    () => (document.querySelector("canvas")?.width ?? 300) < 300,
  );
  const image = await patient
    .getByRole("img", btn("My MedSpace patient QR"))
    .screenshot();
  const account = await db.queueAccount.findUniqueOrThrow({
    where: { subject },
  });
  await patient
    .getByText(formatCode(account.publicId), { exact: true })
    .waitFor();
  await patient.screenshot({
    path: resolve(folder, "patient-id.png"),
    fullPage: true,
  });
  assert(
    !JSON.stringify(await patient.context().cookies()).includes(
      url.split("#")[1],
    ),
  );
  await patient.getByRole("button", btn("Hide ID")).click();
  await patient.getByRole("button", btn("Book for today")).click();
  await patient
    .getByText("Booked · check in on arrival", { exact: true })
    .waitFor();
  await patient.getByRole("button", { name: /Tomorrow/ }).click();
  await patient.getByRole("button", btn("Book for tomorrow")).click();
  await patient
    .getByText("Booked · check in on arrival", { exact: true })
    .waitFor();
  await patient.getByText("Estimated turn", { exact: true }).waitFor();
  await patient.screenshot({
    path: resolve(folder, "tomorrow.png"),
    fullPage: true,
  });
  await patient.getByRole("button", { name: /Today/ }).first().click();
  const getBoard = async (version?: string, view = viewFor(account)) =>
    patient.request.get(
      base +
        "/api/live/portal?clinic=HOME" +
        (version ? "&version=" + version : ""),
      { headers: { "X-Queue-View": view } },
    );
  const fresh = await getBoard();
  assert.equal(fresh.status(), 200);
  assert(fresh.headers()["cache-control"].includes("no-store"));
  const prior = await fresh.json();
  const version = boardVersion(prior.revision, new Date(prior.serverTime));
  const unchanged = await getBoard(version);
  if (unchanged.status() !== 204) {
    const after = await unchanged.json();
    assert.notEqual(
      boardVersion(after.revision, new Date(after.serverTime)),
      version,
    );
  }
  assert.equal((await getBoard(version, "wrong-account")).status(), 401);
  pass(
    "unchanged boards are private and conditional refreshes recheck the active account",
  );
  const before = await db.queueEntry.findFirstOrThrow({
    where: { source: "online" },
    orderBy: { dayKey: "asc" },
  });
  assert.equal(before.arrivedAt, null);
  assert.equal(await db.patient.count(), 0);
  assert.equal(await db.queueEntry.count(), 2);
  pass(
    "invite survives local PKCE round trip, one profile books separate numbers on both days without creating charts",
  );
  const row = desk.getByRole("listitem").filter({ hasText: "Anaya Sen" });
  await row.getByRole("button", btn("Confirm arrival")).waitFor();
  await dr.getByText("Anaya Sen", { exact: true }).waitFor();
  assert.equal(await dr.getByRole("button", btn("Call patient")).count(), 0);
  await desk.screenshot({
    path: resolve(folder, "reception.png"),
    fullPage: true,
  });
  const search = desk.getByLabel("Find by name, phone or file number");
  await search.fill("+91 98765 43210");
  await desk
    .getByText("Online bookings · confirm the person first", { exact: true })
    .waitFor();
  await search.fill("");
  const ctx = desk.context();
  await ctx.clearPermissions();
  await desk.getByRole("button", btn("Scan patient QR")).click();
  await desk.getByText(/Camera unavailable/).waitFor();
  await desk
    .locator("input[type=file]")
    .first()
    .setInputFiles({ name: "qr.png", mimeType: "image/png", buffer: image });
  await desk.getByRole("button", btn("Confirm check-in")).waitFor();
  await desk.getByRole("button", btn("Cancel check-in")).click();
  await desk
    .getByLabel("Patient ID", { exact: true })
    .fill(formatCode(account.publicId));
  await desk.getByRole("button", btn("Look up")).click();
  await desk.getByRole("button", btn("Confirm check-in")).click();
  await patient.getByText("Checked in", { exact: true }).waitFor();
  assert.equal(
    await row.getByRole("button", btn("Share queue link")).count(),
    0,
  );
  assert.equal(
    (
      await db.queueEntry.findFirstOrThrow({
        where: { arrivedAt: { not: null } },
      })
    ).id,
    before.id,
  );
  assert.equal(await db.patient.count(), 1);
  pass(
    "denied camera fallback, real PNG QR decode and typed ID confirm one arrival and update the open patient phone",
  );
  const lookOther = await post(
    secondary,
    "/api/live/lookup",
    "medspace_staff=" + cityStaff,
    { publicId: account.publicId },
  );
  assert.equal(lookOther.status, 404);
  await patient.getByRole("button", btn("Add clinic")).click();
  await patient.locator("input[type=file]").first().setInputFiles({
    name: "clinic.png",
    mimeType: "image/png",
    buffer: inviteImage,
  });
  await patient.getByText("Checked in", { exact: true }).waitFor();
  assert.equal(
    await patient.getByRole("button", btn("Check invite")).count(),
    0,
  );
  pass("an already joined clinic QR goes directly to the current queue");
  await patient.getByRole("button", btn("Add clinic")).click();
  await patient
    .getByLabel("Clinic code or link")
    .fill(cityInvite.code.toLowerCase());
  await patient.getByText("Dr Isha Shah", { exact: true }).waitFor();
  assert.equal(
    await second.queueMember.count(),
    0,
    "no profile is sent until the new clinic is confirmed",
  );
  await patient.getByRole("button", btn("Join clinic")).click();
  await patient.getByText("Dr Isha Shah", { exact: true }).waitFor();
  assert.equal(
    await patient.getByText("Checked in", { exact: true }).count(),
    0,
  );
  await patient.getByRole("button", btn("My ID")).click();
  await patient
    .getByText(formatCode(account.publicId), { exact: true })
    .waitFor();
  await patient.getByRole("button", btn("Hide ID")).click();
  assert.equal(
    (
      await post(secondary, "/api/live/lookup", "medspace_staff=" + cityStaff, {
        publicId: account.publicId,
      })
    ).status,
    200,
  );
  await patient.getByLabel("Choose a clinic").selectOption("HOME");
  await patient.getByText("Checked in", { exact: true }).waitFor();
  pass(
    "second invitation unlocks just that practice, patient ID remains stable and queues are isolated",
  );
  // Generate real video frames from the displayed QR and feed Chrome's
  // fake camera. No photos, private browser state or physical camera needed.
  const yuv = resolve(folder, "synthetic-qr.y4m");
  const grey = await sharp(image)
    .resize(360, 360, { kernel: "nearest" })
    .flatten({ background: "#fff" })
    .extend({ top: 60, bottom: 60, left: 140, right: 140, background: "#fff" })
    .greyscale()
    .raw()
    .toBuffer();
  assert.equal(grey.length, 640 * 480);
  const frame = Buffer.concat([
    Buffer.from("FRAME\n"),
    grey,
    Buffer.alloc((640 * 480) / 2, 128),
  ]);
  await writeFile(
    yuv,
    Buffer.concat([
      Buffer.from("YUV4MPEG2 W640 H480 F15:1 Ip A1:1 C420\n"),
      ...Array(20).fill(frame),
    ]),
  );
  const cameraBrowser = await chromium.launch({
    ...launch,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--use-file-for-fake-video-capture=" + yuv,
    ],
  });
  browsers.push(cameraBrowser);
  const cameraContext = await cameraBrowser.newContext({
    permissions: ["camera"],
    viewport: { width: 375, height: 800 },
  });
  await cameraContext.addCookies([
    { name: "medspace_staff", value: cityStaff, url: secondary },
  ]);
  const camera = await cameraContext.newPage();
  camera.setDefaultTimeout(12000);
  await camera.addInitScript(() => {
    const media = navigator.mediaDevices;
    const getUserMedia = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      const stream = await getUserMedia(constraints);
      Object.assign(window, { testStream: stream });
      return stream;
    };
  });
  debugScreens.push(async () => {
    await camera.screenshot({
      path: resolve(folder, "scanner-debug.png"),
      fullPage: true,
    });
  });
  await camera.goto(secondary + "/queue");
  await camera.getByRole("button", btn("Scan patient QR")).click();
  await camera.getByRole("button", btn("Confirm check-in")).waitFor();
  assert(
    await camera.evaluate(() =>
      (window as unknown as { testStream: MediaStream }).testStream
        .getTracks()
        .every((t) => t.readyState === "ended"),
    ),
  );
  await camera.screenshot({
    path: resolve(folder, "scanned.png"),
    fullPage: true,
  });
  await camera.getByRole("button", btn("Confirm check-in")).click();
  await camera.getByText(/checked in · #/).waitFor();
  assert.equal(await second.patient.count(), 1);
  assert.equal(await db.patient.count(), 1);
  await patient.getByLabel("Choose a clinic").selectOption("CITY");
  await patient.getByText("Checked in", { exact: true }).waitFor();
  await patient.getByLabel("Choose a clinic").selectOption("HOME");
  await patient.getByText("Checked in", { exact: true }).waitFor();
  pass(
    "Chrome camera reads the same QR into a second clinic, stops its video tracks and admits an unbooked walk-in",
  );
  await desk.getByRole("button", btn("New patient")).click();
  await desk.getByLabel("Patient name", { exact: true }).fill("Mira Roy");
  await desk.getByRole("button", btn("Register & check in")).click();
  const secondRow = desk.getByRole("listitem").filter({ hasText: "Mira Roy" });
  await desk.getByRole("button", btn("Reorder")).click();
  await secondRow.getByRole("button", btn("Move earlier")).click();
  await secondRow.getByLabel("Reason").selectOption("Patient request");
  assert.equal(
    await secondRow.getByLabel("Waiting position").inputValue(),
    "1",
  );
  await secondRow.getByRole("button", btn("Move")).click();
  await patient.getByText("1 ahead", { exact: true }).waitFor();
  await desk.screenshot({
    path: resolve(folder, "reorder.png"),
    fullPage: true,
  });
  await desk.getByRole("button", btn("Done")).click();
  await patient.getByText("About 15 min", { exact: true }).waitFor();
  assert(!(await patient.locator("body").innerText()).includes("Mira Roy"));
  const bar = patient.locator(".turn-path i");
  assert.equal(await bar.count(), 1);
  const widthBefore = await bar.getAttribute("style");
  await patient.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await bar.evaluate(
      (el: HTMLElement) => getComputedStyle(el, "::before").animationName,
    ),
    "none",
  );
  await patient.emulateMedia({ reducedMotion: "no-preference" });
  await patient.screenshot({
    path: resolve(folder, "queue.png"),
    fullPage: true,
  });
  await desk.screenshot({
    path: resolve(folder, "desk-active.png"),
    fullPage: true,
  });
  await dr.screenshot({
    path: resolve(folder, "doctor-active.png"),
    fullPage: true,
  });
  await desk.getByRole("button", btn("Reorder")).click();
  await secondRow.getByRole("button", { name: /Mira Roy/ }).click();
  await secondRow.getByLabel("Reason").selectOption("Not here yet");
  await secondRow.getByRole("button", btn("Put on hold")).click();
  await patient.getByText("First in line", { exact: true }).waitFor();
  assert.notEqual(
    await bar.getAttribute("style"),
    widthBefore,
    "confirmed reorder should advance the patient indicator",
  );
  await secondRow
    .getByText(/On hold/)
    .first()
    .waitFor();
  await secondRow.getByRole("button", { name: /Mira Roy/ }).click();
  await secondRow.getByRole("button", btn("Restore at end")).click();
  await secondRow.getByRole("button", btn("Move earlier")).waitFor();
  await desk.getByRole("button", btn("Done")).click();
  assert.equal(
    (await db.queueEntry.findUniqueOrThrow({ where: { id: before.id } }))
      .number,
    before.number,
  );
  pass(
    "staff reorders, holds and restores the line while the patient sees revised ETA and stable anonymous numbers",
  );

  await desk.context().setOffline(true);
  await desk.getByText(/Updates paused/).waitFor({ timeout: 1800 });
  assert.equal(await desk.getByText(/About \d+ min/).count(), 0);
  assert(await desk.getByRole("button", btn("Scan patient QR")).isDisabled());
  await desk.context().setOffline(false);
  await desk.getByText("First in line", { exact: true }).waitFor();
  pass(
    "reception hides waits and disables check-in immediately offline, then recovers",
  );
  await patient.context().setOffline(true);
  await patient.getByText(/Updates paused/).waitFor();
  assert.equal(await bar.count(), 0);
  assert.equal(
    await patient.getByText("First in line", { exact: true }).count(),
    0,
  );
  await patient.context().setOffline(false);
  await patient.getByText("First in line", { exact: true }).waitFor();
  await dr.getByRole("button", btn("Pause queue")).click();
  await patient.getByText("Queue paused", { exact: true }).waitFor();
  await dr.getByRole("button", btn("Resume queue")).click();
  await patient.getByText("First in line", { exact: true }).waitFor();
  pass(
    "offline and paused screens suppress ETA, revalidate access and recover without page reload",
  );

  const firstPatient = dr
    .getByRole("listitem")
    .filter({ hasText: "Anaya Sen" });
  await firstPatient.getByRole("button", btn("Open & start")).click();
  await dr.getByText(/Consultation started/).waitFor();
  await patient.getByText("You’re with the doctor", { exact: true }).waitFor();
  await dr.goto(base);
  dr.once("dialog", (d: { accept: () => Promise<void> }) => d.accept());
  await dr
    .getByRole("listitem")
    .filter({ hasText: "Mira Roy" })
    .getByRole("button", btn("Switch patient"))
    .click();
  await dr.getByText(/Consultation started/).waitFor();
  await patient.getByText(/Visit complete/).waitFor();
  assert.equal(await db.visit.count(), 0);
  assert.equal(
    await db.queueEntry.count({ where: { status: "in_consultation" } }),
    1,
  );
  assert.equal(
    (await db.queueEntry.findUniqueOrThrow({ where: { id: before.id } }))
      .durationSeconds,
    null,
  );
  pass(
    "doctor starts an attended file, explicitly switches the timer, and tiny visits do not teach the model or invent a prescription",
  );

  await patient.getByRole("button", { name: /Tomorrow/ }).click();
  patient.once("dialog", (d: { accept: () => Promise<void> }) => d.accept());
  await patient.getByRole("button", btn("Cancel booking")).click();
  await patient.getByText(/was cancelled/).waitFor();
  let lost = true;
  await patient.route(
    "**/api/live/portal",
    async (route: {
      request: () => { postDataJSON: () => { kind: string } };
      fetch: () => Promise<unknown>;
      abort: () => Promise<void>;
      continue: () => Promise<void>;
    }) => {
      if (lost && route.request().postDataJSON().kind === "book") {
        lost = false;
        await route.fetch();
        await route.abort();
      } else await route.continue();
    },
  );
  await patient.getByRole("button", btn("Book for tomorrow")).click();
  await patient.getByRole("button", btn("Retry request")).click();
  await patient
    .getByText("Booked · check in on arrival", { exact: true })
    .waitFor();
  assert.equal(
    await db.queueEntry.count({
      where: { source: "online", status: "waiting" },
    }),
    1,
  );
  assert.equal(
    (
      await db.queueEntry.findFirstOrThrow({
        where: { source: "online", status: "waiting" },
      })
    ).number,
    2,
  );
  pass(
    "cancel and lost-response retry produce one new booking and preserve committed numbers",
  );
  for (const page of [patient, desk, dr, camera]) {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert(
        await page.evaluate(
          () => document.body.scrollWidth <= window.innerWidth + 1,
        ),
        "mobile overflow at " + width,
      );
    }
  }
  await patient.getByRole("button", btn("Sign out")).click();
  await patient.waitForURL(base + "/welcome/patient");
  assert.equal(
    await db.queueSession.count({ where: { accountId: account.id } }),
    0,
  );
  assert.equal((await getBoard(version)).status(), 401);
  await patient.goto(base + "/welcome/queue");
  await patient.getByRole("button", btn("Continue with Google")).click();
  await patient.getByLabel("Choose a clinic").waitFor();
  await patient.getByRole("button", btn("My ID")).click();
  await patient
    .getByText(formatCode(account.publicId), { exact: true })
    .waitFor();
  assert.equal(exchanges, 2);
  const session = (await patient.context().cookies()).find(
    (c: { name: string }) => c.name === "medspace_queue_account",
  );
  assert(session?.httpOnly);
  assert.equal(await db.patientAccess.count(), 0);
  assert.equal(cleanCode(formatCode(account.publicId)), account.publicId);
  pass(
    "320px and 390px layouts fit, sign-out revokes the session and a later login restores both clinics and the same QR",
  );
  // A queue membership, even after a desk check-in, grants no record access.
  const file = await db.patient.findFirstOrThrow({
    where: { name: "Anaya Sen" },
  });
  const signIn = async (path: string) => {
    await patient.goto(base + path);
    await patient.getByRole("button", btn("Continue with Google")).click();
  };
  const signOut = async () => {
    await patient.getByRole("button", { name: /Sign out/ }).click();
    await patient.waitForURL(base + "/welcome/patient");
  };
  const goCare = () => patient.getByRole("link", btn("Care plan")).click();
  const noCare = async () => {
    const read = await patient.request.get(base + "/api/live?view=patient");
    assert.equal(read.status(), 401);
  };
  await noCare();
  await goCare();
  await patient.getByText(/No approved plan/).waitFor();
  await signOut();
  const access = await db.patientAccess.create({
    data: { patientId: file.id, providerUserId: subject, status: "pending" },
  });
  await signIn("/welcome/queue");
  await patient.getByLabel("Choose a clinic").waitFor();
  await noCare();
  await signOut();
  await db.patientAccess.update({
    where: { id: access.id },
    data: { status: "active" },
  });
  await signIn("/welcome/queue");
  await patient.getByLabel("Choose a clinic").waitFor();
  await goCare();
  await patient.waitForURL(base + "/plan");
  await patient.getByRole("heading", { name: /Anaya/ }).first().waitFor();
  await patient.getByRole("link", btn("My clinics")).click();
  await patient.getByLabel("Choose a clinic").waitFor();
  assert.equal((await getBoard()).status(), 200);
  await signOut();
  await noCare();
  await signIn("/welcome/patient");
  await patient.waitForURL(base + "/plan");
  assert.equal(
    (await getBoard()).status(),
    200,
    "care sign-in must restore the very same queue identity",
  );
  await patient.getByRole("link", btn("My clinics")).click();
  await patient.getByRole("button", btn("My ID")).click();
  await patient
    .getByText(formatCode(account.publicId), { exact: true })
    .waitFor();
  pass(
    "one Google account restores approved care and the original queue ID in both directions, pending access stays closed",
  );
  await signOut();
  const other = await db.patient.findFirstOrThrow({
    where: { name: "Mira Roy" },
  });
  await db.patientAccess.create({
    data: { patientId: other.id, providerUserId: subject, status: "active" },
  });
  await signIn("/welcome/queue");
  await patient.getByLabel("Choose a clinic").waitFor();
  await noCare();
  await goCare();
  await patient.waitForURL(base + "/welcome/patient/who");
  await patient.getByRole("button", { name: /Anaya/ }).click();
  await patient.waitForURL(base + "/plan");
  assert.equal((await getBoard()).status(), 200);
  await signOut();
  subject = randomUUID(); // same synthetic email, different verified subject
  await signIn("/welcome/queue");
  await patient.getByLabel("Clinic code or link").waitFor();
  await noCare();
  assert.equal((await getBoard()).status(), 401);
  pass(
    "family chooser preserves the clinic account, another subject with the same email cannot inherit either identity",
  );
  assert.deepEqual(errors, []);
  console.log("ALL PASS", checks, "invite browser checks");
}
test()
  .catch(async (error) => {
    await Promise.allSettled(debugScreens.map((save) => save()));
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled(browsers.map((browser) => browser.close()));
    for (const app of apps) app.kill("SIGTERM");
    identity.closeAllConnections();
    identity.close();
    await Promise.all([db.$disconnect(), second.$disconnect()]);
  });
