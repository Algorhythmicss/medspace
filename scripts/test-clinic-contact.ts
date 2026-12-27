import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clinicContact, contactLinks, isClinicContactPage } from "../src/lib/clinic-contact";

for (const path of ["/welcome", "/login"]) assert.equal(isClinicContactPage(path), true, path);
for (const path of ["/", "/welcome/patient", "/welcome/patient/who", "/p/private", "/q/private", "/plan", "/queue", "/patients/123", "/visits/123/rx", "/welcome/new-route"]) {
  assert.equal(isClinicContactPage(path), false, `no sales UI on ${path}`);
}
const whatsapp = new URL(contactLinks.whatsapp);
assert.equal(whatsapp.origin, "https://wa.me");
assert.equal(whatsapp.pathname, "/917014531025");
assert.equal(whatsapp.searchParams.get("text"), clinicContact.message);
const gmail = new URL(contactLinks.gmail);
assert.equal(gmail.origin, "https://mail.google.com");
assert.equal(gmail.searchParams.get("to"), "ayushhhudd@gmail.com");
assert.equal(gmail.searchParams.get("body"), clinicContact.message);
assert.equal(gmail.searchParams.get("su"), clinicContact.subject);
assert.equal(contactLinks.call, "tel:+917014531025");
assert.equal(new URL(contactLinks.email).searchParams.get("body"), clinicContact.message);
const component = readFileSync(new URL("../src/components/ClinicContact.tsx", import.meta.url), "utf8");
assert.match(component, /aria-labelledby="clinic-contact-title"/);
assert.match(component, /showModal\(\)/);
assert.match(component, /onClose=.*opener\.current\?\.focus/);
assert.match(component, /referrerPolicy="no-referrer"/);
assert.doesNotMatch(component, /fetch\(|localStorage|sessionStorage|window\.location|track\(|fbq\(/);
console.log("PASS: contact route allowlist, business destinations, encoded drafts and privacy guards");
