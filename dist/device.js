import {
  collectDoctor,
  formatDoctor
} from "./chunk-43E4FT4W.js";
import {
  deviceTargets,
  qaExtension
} from "./chunk-YEGBSV5L.js";
import {
  DEFAULT_RUN_TIMEOUT_MS,
  NO_TIMEOUT,
  androidDeviceKeys,
  browserstackConfig,
  cloudDeviceKeys,
  createDeviceContext,
  deviceConfig,
  deviceToolsConfig,
  emulatorDeviceKeys,
  hostProxyConfig,
  iosDeviceKeys,
  qaConfigOf,
  qaDeviceConfig,
  resolveDevice,
  rigConfig,
  simulatorDeviceKeys,
  systemDeviceDeps,
  telegramDeviceConfig,
  withDevice
} from "./chunk-TYSAZPPF.js";
import "./chunk-SNDZLC7B.js";
import "./chunk-7LNSZJZB.js";
import {
  QA_TARGETS
} from "./chunk-6MUZHHCR.js";
import "./chunk-W4O3YTED.js";
import "./chunk-53M6IOKX.js";
import {
  deviceKind,
  deviceKindNames,
  deviceKindSources,
  registerDeviceKind
} from "./chunk-3LQSTEGZ.js";
import "./chunk-BTJG7GLD.js";
import "./chunk-N6G3DBRC.js";
import "./chunk-62VIRJ2H.js";
import "./chunk-ZYIHPZ3V.js";
import "./chunk-HXQRD5JA.js";
import "./chunk-FY74G34G.js";
import "./chunk-CWV3YPXB.js";
import "./chunk-ED54ZHZU.js";
import "./chunk-KZAMMESH.js";
import "./chunk-YKX37RJG.js";
import "./chunk-I52564IV.js";
import "./chunk-I4K4P4GZ.js";
import "./chunk-YDFQPHPI.js";
import "./chunk-DMQDIH5J.js";
import "./chunk-2ZWT4EZS.js";
import "./chunk-5BUZECXG.js";
import "./chunk-5TBCPPD3.js";
import "./chunk-LV2MQDBY.js";
import "./chunk-C4NPSQOA.js";
import "./chunk-42WWWMVO.js";
import "./chunk-277Y4WQJ.js";
import "./chunk-KCJ7A64B.js";
import "./chunk-B7UB2WOJ.js";
import "./chunk-RFUDK5EX.js";
import "./chunk-APRIQSSG.js";
import "./chunk-OF544TQR.js";
import "./chunk-3OHR7PBT.js";
import "./chunk-GZ2IEQDP.js";
import "./chunk-2VQTE6KZ.js";
import "./chunk-TQCRYULZ.js";
import "./chunk-SA2YN55L.js";
import {
  CONFIG,
  provider
} from "./chunk-5AJ7M7K5.js";
import "./chunk-KK6DCU3O.js";

// src/device/provider.mts
var qaDeviceProvider = provider({
  name: "qa-device",
  requires: ["kernel", "qa"],
  register: () => void 0,
  boot(app) {
    const config = withDevice(app.get(CONFIG).section("qa"));
    app.get(QA_TARGETS).add(deviceTargets(config));
  }
});
export {
  DEFAULT_RUN_TIMEOUT_MS,
  NO_TIMEOUT,
  androidDeviceKeys,
  browserstackConfig,
  cloudDeviceKeys,
  collectDoctor,
  createDeviceContext,
  deviceConfig,
  deviceKind,
  deviceKindNames,
  deviceKindSources,
  deviceTargets,
  deviceToolsConfig,
  emulatorDeviceKeys,
  formatDoctor,
  hostProxyConfig,
  iosDeviceKeys,
  qaConfigOf,
  qaDeviceConfig,
  qaDeviceProvider,
  qaExtension,
  registerDeviceKind,
  resolveDevice,
  rigConfig,
  simulatorDeviceKeys,
  systemDeviceDeps,
  telegramDeviceConfig,
  withDevice
};
//# sourceMappingURL=device.js.map