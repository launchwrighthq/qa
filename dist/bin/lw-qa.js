import {
  qaExtension
} from "../chunk-HCMQJE4J.js";
import {
  qaExtension as qaExtension2
} from "../chunk-YEGBSV5L.js";
import "../chunk-TYSAZPPF.js";
import {
  qaCommand
} from "../chunk-SNDZLC7B.js";
import "../chunk-7LNSZJZB.js";
import "../chunk-6MUZHHCR.js";
import "../chunk-W4O3YTED.js";
import "../chunk-53M6IOKX.js";
import "../chunk-3LQSTEGZ.js";
import "../chunk-BTJG7GLD.js";
import "../chunk-N6G3DBRC.js";
import "../chunk-62VIRJ2H.js";
import "../chunk-ZYIHPZ3V.js";
import "../chunk-HXQRD5JA.js";
import "../chunk-FY74G34G.js";
import "../chunk-CWV3YPXB.js";
import "../chunk-ED54ZHZU.js";
import "../chunk-KZAMMESH.js";
import "../chunk-YKX37RJG.js";
import "../chunk-I52564IV.js";
import "../chunk-I4K4P4GZ.js";
import "../chunk-YDFQPHPI.js";
import "../chunk-DMQDIH5J.js";
import "../chunk-2ZWT4EZS.js";
import "../chunk-5BUZECXG.js";
import "../chunk-5TBCPPD3.js";
import "../chunk-LV2MQDBY.js";
import "../chunk-C4NPSQOA.js";
import "../chunk-42WWWMVO.js";
import "../chunk-277Y4WQJ.js";
import "../chunk-KCJ7A64B.js";
import "../chunk-B7UB2WOJ.js";
import "../chunk-RFUDK5EX.js";
import "../chunk-APRIQSSG.js";
import "../chunk-OF544TQR.js";
import "../chunk-3OHR7PBT.js";
import "../chunk-GZ2IEQDP.js";
import "../chunk-2VQTE6KZ.js";
import "../chunk-TQCRYULZ.js";
import "../chunk-SA2YN55L.js";
import "../chunk-5AJ7M7K5.js";
import {
  LaunchwrightError,
  isCodedError
} from "../chunk-KK6DCU3O.js";

// src/services/qa-toml.mts
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { parse as parseToml } from "smol-toml";
var QA_TOML_FILES = ["qa.toml", ".lw/qa.toml"];
var REF = /\$\$\{|\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}|\$\{[^}]*\}?/g;
function interpolateEnv(text, env, key, file) {
  return text.replace(REF, (match, name, fallback) => {
    if (match === "$${") return "${";
    if (name === void 0) {
      throw new LaunchwrightError("qa.config.env", `${file}: key ${key} has a malformed env reference. Write \${NAME} or \${NAME:-default}.`, { context: { key, file } });
    }
    const value = env[name];
    if (fallback !== void 0) return value === void 0 || value === "" ? fallback : value;
    if (value !== void 0) return value;
    throw new LaunchwrightError("qa.config.env", `${file}: key ${key} names the env key ${name}, which is not set and has no default. Set ${name}, or write \${${name}:-<default>}.`, {
      context: { key, file, envKey: name }
    });
  });
}
function interpolateTree(value, env, path, file) {
  if (typeof value === "string") return interpolateEnv(value, env, path || "(root)", file);
  if (Array.isArray(value)) return value.map((item, i) => interpolateTree(item, env, `${path}[${i}]`, file));
  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolateTree(v, env, path ? `${path}.${k}` : k, file)]));
  }
  return value;
}
function loadQaToml(cwd, env) {
  for (const name of QA_TOML_FILES) {
    const path = join(cwd, name);
    if (!existsSync(path)) continue;
    let parsed;
    try {
      parsed = parseToml(readFileSync(path, "utf8"));
    } catch (err) {
      throw new LaunchwrightError("qa.config.toml", `${name} is not valid TOML.`, { cause: err, context: { file: name } });
    }
    const sections = "qa" in parsed ? parsed : { qa: parsed };
    return interpolateTree(sections, env, "", name);
  }
  return {};
}

// src/bin/lw-qa.mts
function loadSections(cwd) {
  try {
    return loadQaToml(cwd, process.env);
  } catch (err) {
    if (!isCodedError(err)) throw err;
    process.stderr.write(`lw-qa: ${err.message} [${err.code}]
`);
    process.exit(2);
  }
}
function flushed(stream) {
  return new Promise((done) => {
    stream.write("", () => done());
  });
}
async function run(cwd) {
  try {
    return await qaCommand.run(process.argv.slice(2), {
      cwd,
      out: (line) => process.stdout.write(`${line}
`),
      err: (line) => process.stderr.write(`${line}
`),
      config: loadSections(cwd),
      env: process.env.LW_ENV ?? "local",
      processEnv: process.env,
      commandName: "lw-qa",
      extensions: [qaExtension2, qaExtension]
    });
  } catch (err) {
    if (!isCodedError(err)) throw err;
    process.stderr.write(`lw-qa: ${err.message} [${err.code}]
`);
    return 2;
  }
}
var code = await run(process.cwd());
process.exitCode = code;
await Promise.all([flushed(process.stdout), flushed(process.stderr)]);
process.exit(code);
//# sourceMappingURL=lw-qa.js.map