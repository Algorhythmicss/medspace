import assert from "node:assert/strict";
import { publicDemoPasscode } from "../src/lib/auth";

// Synthetic credentials only. This test never loads deployment environment files.
process.env.MEDSPACE_PASSCODE = "111111";
process.env.MEDSPACE_STAFF_PASSCODE = "222222";
for (const flag of [undefined, "false", "TRUE", "1"]) {
  if (flag === undefined) delete process.env.MEDSPACE_PUBLIC_DEMO_ACCESS;
  else process.env.MEDSPACE_PUBLIC_DEMO_ACCESS = flag;
  assert.equal(publicDemoPasscode("doctor"), null);
  assert.equal(publicDemoPasscode("staff"), null);
}
process.env.MEDSPACE_PUBLIC_DEMO_ACCESS = "true";
assert.equal(publicDemoPasscode("doctor"), "111111");
assert.equal(publicDemoPasscode("staff"), "222222");
process.env.MEDSPACE_STAFF_PASSCODE = "111111";
assert.equal(publicDemoPasscode("staff"), null);
delete process.env.MEDSPACE_STAFF_PASSCODE;
assert.equal(publicDemoPasscode("staff"), null);
delete process.env.MEDSPACE_PASSCODE;
assert.equal(publicDemoPasscode("doctor"), null);
console.log("PASS demo access: explicit opt-in, correct role, missing/disabled codes hidden");
