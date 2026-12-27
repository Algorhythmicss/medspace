import { telLink, waLink } from "@/lib/phone";

// Public business contacts, reused from WhyWorks with the owner's approval.
// Never include a patient, visit, signed link or current URL in these drafts.
export const clinicContact = {
  email: "ayushhhudd@gmail.com",
  phone: "+91 70145 31025",
  subject: "MedSpace — clinic trial and a quick call",
  message:
    "Hi Ayush, I’m interested in MedSpace for my clinic and the 1-month free trial. Could we arrange a quick call?\n\nClinic and city: \nPreferred time: ",
};

export const contactLinks = {
  whatsapp: waLink(clinicContact.phone, clinicContact.message)!,
  call: telLink(clinicContact.phone)!,
  gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(clinicContact.email)}&su=${encodeURIComponent(clinicContact.subject)}&body=${encodeURIComponent(clinicContact.message)}`,
  email: `mailto:${clinicContact.email}?subject=${encodeURIComponent(clinicContact.subject)}&body=${encodeURIComponent(clinicContact.message)}`,
};

// An explicit allowlist keeps sales UI off care plans, assessments, queues and
// authenticated clinical screens, including unknown future routes.
export function isClinicContactPage(pathname: string): boolean {
  return pathname === "/welcome" || pathname === "/login";
}
