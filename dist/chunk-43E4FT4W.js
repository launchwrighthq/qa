import {
  DEFAULT_WEBKIT_PORTS,
  androidHandle,
  avdExists,
  booted,
  budget,
  budgetLine,
  createBrowserstackClient,
  deviceAccess,
  deviceKeys,
  deviceState,
  keyguard,
  listSimulators,
  out,
  proxyCommand,
  resolveDevice,
  said,
  sdkRoot,
  simulatorDeviceKeys,
  simulatorReadiness,
  stateFix
} from "./chunk-TYSAZPPF.js";
import {
  deviceKind
} from "./chunk-3LQSTEGZ.js";
import {
  isCodedError
} from "./chunk-KK6DCU3O.js";

// src/device/services/doctor.mts
var pass = (scope, name, detail) => ({ scope, name, ok: true, detail });
var fail = (scope, name, detail, fix, optional = false) => ({ scope, name, ok: false, detail, fix, ...optional ? { optional } : {} });
function parseScrcpyVersion(text) {
  const m = /scrcpy\s+v?(\d+(?:\.\d+)*)/i.exec(text);
  return m ? m[1].split(".").map(Number) : null;
}
function versionAtLeast(have, want) {
  for (let i = 0; i < Math.max(have.length, want.length); i += 1) {
    const a = have[i] ?? 0;
    const b = want[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}
async function guard(scope, name, fn) {
  try {
    return await fn();
  } catch (err) {
    if (isCodedError(err)) return fail(scope, name, err.code, err.message);
    throw err;
  }
}
async function toolChecks(ctx, devices) {
  const tools = ctx.config.device.tools;
  const run = (bin, args) => ctx.deps.run.run(bin, args, { timeoutMs: 15e3 });
  const android = devices.filter((d) => deviceKind(d.device.kind).access === "adb");
  const checks = [];
  if (android.length > 0) {
    const adb = await run(tools.adb, ["version"]);
    checks.push(
      adb.code === 0 ? pass("tool", "adb", out(adb).split("\n")[0]?.trim() ?? "") : fail("tool", "adb", said(adb) || `exit ${adb.code}`, 'Install Android platform-tools (sdkmanager "platform-tools", or the distro adb), or set qa.device.tools.adb.')
    );
    const usesScrcpy = android.some((d) => d.device.recorder === "scrcpy");
    const sc = await run(tools.scrcpy, ["--version"]);
    const have = sc.code === 0 ? parseScrcpyVersion(out(sc)) : null;
    const want = tools.scrcpyVersion.split(".").map(Number);
    const fix = `Install scrcpy ${tools.scrcpyVersion} or newer (github.com/Genymobile/scrcpy/releases), or set qa.device.tools.scrcpy. Older builds fail on Android 15 and later.`;
    if (!have) checks.push(fail("tool", "scrcpy", said(sc) || "not installed", fix, !usesScrcpy));
    else if (!versionAtLeast(have, want)) checks.push(fail("tool", "scrcpy", `version ${have.join(".")} is older than ${tools.scrcpyVersion}`, fix, !usesScrcpy));
    else checks.push(pass("tool", "scrcpy", `version ${have.join(".")}`));
  }
  if (devices.length > 0) {
    const ff = await run(tools.ffmpeg, ["-version"]);
    checks.push(
      ff.code === 0 ? pass("tool", "ffmpeg", out(ff).split("\n")[0]?.trim() ?? "") : fail("tool", "ffmpeg", said(ff) || "not installed", "Install ffmpeg: the blank-video check of every device video needs it. Or set qa.device.tools.ffmpeg.")
    );
  }
  return checks;
}
async function rigChecks(ctx, devices) {
  const checks = [];
  for (const name of [...new Set(devices.map((d) => d.rigName))].sort()) {
    const rig = ctx.rigs.get(name);
    if (rig.config.transport !== "ssh") continue;
    checks.push(
      await guard(`rig ${name}`, "ssh", async () => {
        await rig.ensure();
        return pass(`rig ${name}`, "ssh", `master open to ${rig.config.host}, BatchMode=yes`);
      })
    );
  }
  return checks;
}
async function androidChecks(ctx, d) {
  const scope = `device ${d.name}`;
  const checks = [];
  const h = androidHandle(ctx, d.name, deviceKind(d.device.kind).target);
  if (h.emulator) {
    const avd = h.emulator.avd;
    checks.push(
      await guard(scope, "sdk", async () => {
        const root = await sdkRoot(h.rig);
        return root ? pass(scope, "sdk", root) : fail(scope, "sdk", `no Android SDK on rig ${h.rig.name}`, `Install the Android SDK command-line tools on rig ${h.rig.name}, then run sdkmanager "emulator" "platform-tools" and the system image of AVD ${avd}.`);
      }),
      await guard(
        scope,
        "avd",
        async () => await avdExists(h.rig, avd) ? pass(scope, "avd", avd) : fail(scope, "avd", `no AVD ${avd} on rig ${h.rig.name}`, `Create AVD ${avd} with avdmanager on rig ${h.rig.name}.`)
      ),
      await guard(
        scope,
        "boot",
        async () => pass(scope, "boot", await booted(h.adb) ? `${h.adb.serial} booted` : `${h.adb.serial} not booted; lw qa device open boots it`)
      )
    );
    return checks;
  }
  checks.push(
    await guard(scope, "pairing", async () => {
      const state = await deviceState(h.rig, h.adb.serial, ctx.deps, ctx.config.device.tools.adb);
      return state === "device" ? pass(scope, "pairing", `${h.adb.serial} attached`) : fail(scope, "pairing", `adb state ${state}`, stateFix(state, h.adb.serial, h.rig.name));
    })
  );
  if (checks.at(-1)?.ok) {
    checks.push(
      await guard(scope, "screen lock", async () => {
        const lock = await keyguard(h.adb);
        if (lock === "open") return pass(scope, "screen lock", "unlocked");
        if (lock === "swipe") return fail(scope, "screen lock", "the lock screen shows", `Dismiss it: adb -s ${h.adb.serial} shell wm dismiss-keyguard on rig ${h.rig.name}.`);
        return fail(scope, "screen lock", "locked with a PIN, pattern or password", `A person unlocks ${d.name} by hand. lw never enters a credential.`);
      })
    );
  }
  return checks;
}
async function iosChecks(ctx, d) {
  const scope = `device ${d.name}`;
  const rig = ctx.rigs.get(d.rigName);
  const [listPort, pagePort] = [rig.config.webkitPorts?.[0] ?? DEFAULT_WEBKIT_PORTS[0], rig.config.webkitPorts?.[1] ?? DEFAULT_WEBKIT_PORTS[1]];
  const proxy = await guard(scope, "ios_webkit_debug_proxy", async () => {
    const res = await rig.exec("command -v ios_webkit_debug_proxy || true; echo ---; pgrep -x ios_webkit_debug_proxy | wc -l");
    const [head = "", tail = ""] = out(res).split("---");
    const path = head.trim().split("\n")[0] ?? "";
    if (!path) return fail(scope, "ios_webkit_debug_proxy", `not installed on rig ${rig.name}`, `Run brew install ios-webkit-debug-proxy on rig ${rig.name}.`);
    if (!(Number(tail.trim()) > 0)) {
      return fail(scope, "ios_webkit_debug_proxy", `installed on rig ${rig.name} and not running`, `Start it at the console of rig ${rig.name}: ${proxyCommand(listPort, pagePort)}. It runs under sudo, so lw never starts it.`);
    }
    return pass(scope, "ios_webkit_debug_proxy", `running on rig ${rig.name}`);
  });
  const checks = [proxy];
  if (proxy.ok) {
    checks.push(
      await guard(scope, "pairing", async () => {
        const access = await deviceAccess(ctx, d.name);
        await access.close();
        return pass(scope, "pairing", "the iPhone is in the proxy device list");
      })
    );
  }
  return checks;
}
async function simulatorChecks(ctx, d) {
  const scope = `device ${d.name}`;
  const rig = ctx.rigs.get(d.rigName);
  const keys = deviceKeys(d.name, d.device, simulatorDeviceKeys);
  const sims = await guard(scope, "simctl", async () => {
    const all = await listSimulators(rig);
    const up = all.filter((s) => s.booted && (!keys.udid || s.udid === keys.udid));
    return up.length > 0 ? pass(scope, "simctl", `${up.length} booted simulator(s)`) : fail(scope, "simctl", "no booted simulator", `Boot the simulator at the console of rig ${rig.name}. lw never boots one: it can hold a signed-in Telegram.`);
  });
  const reason = simulatorReadiness(d.name, keys);
  return [sims, reason ? fail(scope, "input tool", "no input tool is configured", reason) : pass(scope, "input tool", String(keys.inputTool))];
}
async function cloudChecks(ctx, d) {
  const scope = `device ${d.name}`;
  const cfg = ctx.config.device.browserstack;
  return [
    await guard(scope, "browserstack", async () => pass(scope, "browserstack", budgetLine(await budget(createBrowserstackClient(cfg, ctx.deps)), cfg)))
  ];
}
function checksOf(kind) {
  if (kind.access === "adb") return androidChecks;
  if (kind.access === "webkit") return kind.simulator === true ? simulatorChecks : iosChecks;
  return cloudChecks;
}
async function collectDoctor(ctx, deviceName) {
  const names = deviceName ? [deviceName] : Object.keys(ctx.config.device.devices).sort();
  const devices = names.map((n) => resolveDevice(ctx.config, n));
  const checks = [...await toolChecks(ctx, devices), ...await rigChecks(ctx, devices)];
  const rigDown = new Set(checks.filter((c) => c.scope.startsWith("rig ") && !c.ok).map((c) => c.scope.slice(4)));
  for (const d of devices) {
    if (rigDown.has(d.rigName)) {
      checks.push(fail(`device ${d.name}`, "rig", `rig ${d.rigName} is not reachable`, `Fix the ssh check of rig ${d.rigName} first.`));
      continue;
    }
    try {
      checks.push(...await checksOf(deviceKind(d.device.kind))(ctx, d));
    } catch (err) {
      if (!isCodedError(err)) throw err;
      checks.push(fail(`device ${d.name}`, "config", err.code, err.message));
    }
  }
  return checks;
}
function formatDoctor(checks) {
  const lines = [];
  for (const c of checks) {
    const mark = c.ok ? "ok  " : c.optional ? "warn" : "FAIL";
    lines.push(`${mark} ${c.scope.padEnd(18)} ${c.name.padEnd(24)} ${c.detail}`);
    if (!c.ok && c.fix) lines.push(`     fix: ${c.fix}`);
  }
  const blocking = checks.filter((c) => !c.ok && !c.optional).length;
  lines.push(blocking === 0 ? "verdict: ready" : `verdict: ${blocking} check(s) fail`);
  return lines;
}

export {
  collectDoctor,
  formatDoctor
};
//# sourceMappingURL=chunk-43E4FT4W.js.map