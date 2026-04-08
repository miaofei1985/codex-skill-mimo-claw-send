#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright-core");

function parseArgs(argv) {
  const args = {
    headed: false,
    timeoutMs: 180000,
    waitAfterSendMs: 8000,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      continue;
    }

    const key = token.slice(2);
    if (key === "headed") {
      args.headed = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined) {
      throw new Error(`Missing value for --${key}`);
    }
    i += 1;

    if (key === "timeout-ms") {
      args.timeoutMs = Number(value);
    } else if (key === "wait-after-send-ms") {
      args.waitAfterSendMs = Number(value);
    } else {
      args[key] = value;
    }
  }

  if (!args.cookies) {
    throw new Error("Missing required argument --cookies");
  }
  if (!args["local-storage"]) {
    throw new Error("Missing required argument --local-storage");
  }
  if (!args.prompt && !args["prompt-file"]) {
    throw new Error("Provide either --prompt or --prompt-file");
  }
  if (!Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0) {
    throw new Error("--timeout-ms must be a positive number");
  }
  if (!Number.isFinite(args.waitAfterSendMs) || args.waitAfterSendMs < 0) {
    throw new Error("--wait-after-send-ms must be zero or a positive number");
  }

  return args;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readPrompt(args) {
  if (args["prompt-file"]) {
    return fs.readFileSync(path.resolve(args["prompt-file"]), "utf8");
  }
  return String(args.prompt);
}

function normalizeSameSite(raw) {
  const value = String(raw || "").toLowerCase();
  if (value === "lax") {
    return "Lax";
  }
  if (value === "strict") {
    return "Strict";
  }
  if (value === "none" || value === "no_restriction") {
    return "None";
  }
  return undefined;
}

function normalizeCookies(rawCookies) {
  if (!Array.isArray(rawCookies)) {
    throw new Error("Cookie export must be a JSON array.");
  }

  return rawCookies.map((cookie) => {
    const normalized = {
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path || "/",
      httpOnly: Boolean(cookie.httpOnly),
      secure: Boolean(cookie.secure),
    };

    const sameSite = normalizeSameSite(cookie.sameSite);
    if (sameSite) {
      normalized.sameSite = sameSite;
    }

    if (cookie.expirationDate) {
      const expires = Math.floor(new Date(cookie.expirationDate).getTime() / 1000);
      if (Number.isFinite(expires)) {
        normalized.expires = expires;
      }
    }

    return normalized;
  });
}

function normalizeLocalStorage(rawStorage) {
  if (Array.isArray(rawStorage)) {
    const result = {};
    for (const entry of rawStorage) {
      if (entry && typeof entry === "object" && "key" in entry) {
        result[String(entry.key)] = typeof entry.value === "string" ? entry.value : JSON.stringify(entry.value);
      }
    }
    return result;
  }

  if (rawStorage && typeof rawStorage === "object") {
    return Object.fromEntries(
      Object.entries(rawStorage).map(([key, value]) => [
        key,
        typeof value === "string" ? value : JSON.stringify(value),
      ]),
    );
  }

  throw new Error("localStorage export must be a JSON object or key/value array.");
}

function detectChrome() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ];

  return candidates.find((candidate) => fs.existsSync(candidate));
}

function ensureArtifactDir(rawPath) {
  const artifactDir = rawPath || path.join(os.tmpdir(), "mimo-claw-send");
  fs.mkdirSync(artifactDir, { recursive: true });
  return artifactDir;
}

function formatRemaining(expireTime) {
  if (!Number.isFinite(expireTime)) {
    return null;
  }
  return expireTime - Date.now();
}

async function fetchJson(page, relativeUrl) {
  return page.evaluate(async (url) => {
    try {
      const response = await fetch(url, { credentials: "include" });
      const text = await response.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch (error) {
        data = { raw: text };
      }
      return { ok: response.ok, statusCode: response.status, data };
    } catch (error) {
      return { ok: false, statusCode: null, data: null, error: String(error) };
    }
  }, relativeUrl);
}

async function getPageText(page) {
  return page.evaluate(() => (document.body ? document.body.innerText.slice(0, 12000) : ""));
}

function extractStatusSummary(statusPayload) {
  const data = statusPayload && typeof statusPayload === "object" ? statusPayload.data : null;
  const nested = data && typeof data === "object" ? data.data : null;
  const expireTime = nested && Number.isFinite(nested.expireTime) ? nested.expireTime : null;
  return {
    ok: Boolean(statusPayload && statusPayload.ok),
    statusCode: statusPayload ? statusPayload.statusCode : null,
    code: data && "code" in data ? data.code : null,
    msg: data && "msg" in data ? data.msg : null,
    state: nested && "status" in nested ? nested.status : null,
    requestId: nested && "requestId" in nested ? nested.requestId : null,
    message: nested && "message" in nested ? nested.message : null,
    expireTime,
    remainingMs: formatRemaining(expireTime),
  };
}

async function clickCookieAccept(page) {
  const buttons = page.locator("button");
  const count = await buttons.count();
  for (let index = 0; index < count; index += 1) {
    const text = ((await buttons.nth(index).innerText().catch(() => "")) || "").trim();
    if (text.includes("全部接受")) {
      await buttons.nth(index).click({ force: true, timeout: 5000 }).catch(() => {});
      return true;
    }
  }
  return false;
}

async function clickButtonByText(page, expectedText) {
  const buttons = page.locator("button");
  const count = await buttons.count();
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const text = ((await button.innerText().catch(() => "")) || "").trim();
    if (text === expectedText) {
      await button.click({ force: true, timeout: 20000 });
      return true;
    }
  }
  return false;
}

async function ensureAgreementChecked(page) {
  const checkbox = page.locator('button[role="checkbox"]').first();
  if ((await checkbox.count()) === 0) {
    return false;
  }

  const checked = await checkbox.getAttribute("aria-checked");
  if (checked !== "true") {
    await checkbox.click({ force: true, timeout: 20000 });
  }

  return (await checkbox.getAttribute("aria-checked")) === "true";
}

async function getSessionSnapshot(page) {
  const [pageText, userInfo, statusInfo] = await Promise.all([
    getPageText(page),
    fetchJson(page, "/open-apis/user/mi/get"),
    fetchJson(page, "/open-apis/user/mimo-claw/status"),
  ]);

  return {
    pageText,
    loginDetected: !pageText.includes("未登录") && Boolean(userInfo.ok),
    userInfo: {
      ok: userInfo.ok,
      statusCode: userInfo.statusCode,
      code: userInfo.data && "code" in userInfo.data ? userInfo.data.code : null,
      msg: userInfo.data && "msg" in userInfo.data ? userInfo.data.msg : null,
    },
    clawStatus: extractStatusSummary(statusInfo),
  };
}

async function maybeCreateClaw(page, actions) {
  const clickedCreate = await clickButtonByText(page, "立即创建");
  if (!clickedCreate) {
    return false;
  }
  actions.push("clicked-create");
  await page.waitForTimeout(1000);
  await ensureAgreementChecked(page);
  actions.push("checked-agreement");
  const clickedContinue = await clickButtonByText(page, "继续创建");
  if (clickedContinue) {
    actions.push("clicked-continue-create");
  }
  return clickedContinue;
}

async function waitForAvailable(page, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const snapshot = await getSessionSnapshot(page);
    if (snapshot.clawStatus.state === "AVAILABLE") {
      return snapshot;
    }
    if (!snapshot.pageText.includes("正在创建 MiMo Claw") && snapshot.clawStatus.state && snapshot.clawStatus.state !== "CREATING") {
      return snapshot;
    }
    await page.waitForTimeout(5000);
  }
  return getSessionSnapshot(page);
}

async function saveScreenshot(page, artifactDir, name) {
  const filePath = path.join(artifactDir, name);
  await page.screenshot({ path: filePath, fullPage: true }).catch(() => {});
  return filePath;
}

async function sendPrompt(page, prompt, waitAfterSendMs, actions) {
  const textarea = page.locator('textarea[placeholder*="有问题"]').first();
  await textarea.waitFor({ state: "visible", timeout: 20000 });
  await textarea.fill(prompt);
  actions.push("filled-textarea");

  const sendButton = page.locator('button[data-track-id="claw-send-btn"]').first();
  await page.waitForFunction(
    () => {
      const button = document.querySelector('button[data-track-id="claw-send-btn"]');
      return !!button && !button.hasAttribute("disabled");
    },
    { timeout: 20000 },
  );

  await sendButton.click({ force: true, timeout: 20000 });
  actions.push("clicked-send");

  if (waitAfterSendMs > 0) {
    await page.waitForTimeout(waitAfterSendMs);
  }

  const pageText = await getPageText(page);
  const echoed = pageText.includes(prompt.trim());
  return { echoed, pageText };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const prompt = readPrompt(args);
  const cookiePath = path.resolve(args.cookies);
  const localStoragePath = path.resolve(args["local-storage"]);
  const rawCookies = readJson(cookiePath);
  const rawLocalStorage = readJson(localStoragePath);
  const cookies = normalizeCookies(rawCookies);
  const localStorageValues = normalizeLocalStorage(rawLocalStorage);

  const xiaomiCookieDomains = [...new Set(cookies.map((cookie) => cookie.domain).filter((domain) => domain && domain.includes("xiaomimimo.com")))];
  if (xiaomiCookieDomains.length === 0) {
    throw new Error("Cookie export does not contain any .xiaomimimo.com cookies.");
  }
  if (!Object.prototype.hasOwnProperty.call(localStorageValues, "hasLoggedIn")) {
    throw new Error("localStorage export does not contain hasLoggedIn.");
  }

  const chromeExecutable = detectChrome();
  if (!chromeExecutable) {
    throw new Error("Chrome or Edge executable not found in standard Windows paths.");
  }

  const artifactDir = ensureArtifactDir(args["artifact-dir"]);
  const browser = await chromium.launch({
    executablePath: chromeExecutable,
    headless: !args.headed,
  });

  const actions = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
    await context.addCookies(cookies);
    await context.addInitScript((values) => {
      for (const [key, value] of Object.entries(values)) {
        window.localStorage.setItem(key, value);
      }
    }, localStorageValues);

    const page = await context.newPage();
    await page.goto("https://aistudio.xiaomimimo.com/#/", { waitUntil: "networkidle", timeout: 120000 });
    if (await clickCookieAccept(page)) {
      actions.push("accepted-cookie-banner");
      await page.waitForTimeout(500);
    }

    const screenshots = {
      home: await saveScreenshot(page, artifactDir, "mimo-send-home.png"),
    };

    let snapshot = await getSessionSnapshot(page);
    if (!snapshot.loginDetected) {
      throw new Error("Authentication did not stick. The page still appears logged out.");
    }

    if (snapshot.clawStatus.state !== "AVAILABLE") {
      const created = await maybeCreateClaw(page, actions);
      if (created) {
        screenshots.creating = await saveScreenshot(page, artifactDir, "mimo-send-creating.png");
        snapshot = await waitForAvailable(page, args.timeoutMs);
      }
    }

    if (snapshot.clawStatus.state !== "AVAILABLE") {
      throw new Error(`MiMo Claw is not available. Current state: ${snapshot.clawStatus.state || "unknown"}`);
    }

    const sendResult = await sendPrompt(page, prompt, args.waitAfterSendMs, actions);
    screenshots.final = await saveScreenshot(page, artifactDir, "mimo-send-final.png");

    const result = {
      ok: true,
      chromeExecutable,
      loginDetected: snapshot.loginDetected,
      inputSummary: {
        cookieCount: cookies.length,
        cookieDomains: xiaomiCookieDomains,
        localStorageKeys: Object.keys(localStorageValues).sort(),
        promptLength: prompt.length,
        promptPreview: prompt.slice(0, 200),
      },
      actions,
      clawStatus: snapshot.clawStatus,
      sendResult: {
        echoedPromptInPage: sendResult.echoed,
      },
      pageSummary: {
        showsLoggedOut: sendResult.pageText.includes("未登录"),
        currentUrl: "https://aistudio.xiaomimimo.com/#/",
      },
      screenshots,
    };

    console.log(JSON.stringify(result, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(
    JSON.stringify(
      {
        ok: false,
        error: error.message,
      },
      null,
      2,
    ),
  );
  process.exit(1);
});
