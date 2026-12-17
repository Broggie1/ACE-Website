import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const enquiryTypes = ["General enquiry","Suggest a site","Host a project","Partnership","Volunteer / skills","Privacy / data request","Complaint / feedback","Media / other"] as const;
const contactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  organisation: z.string().trim().max(160).optional().default(""),
  enquiryType: z.enum(enquiryTypes),
  postcode: z.string().trim().max(16).optional().default(""),
  message: z.string().trim().min(10).max(5000),
  website: z.string().max(0).optional().default(""),
  privacyAcknowledged: z.literal(true),
});

type ContactResult = { ok: boolean; reference?: string };
export const submitAceContact = createServerFn({method:"POST"}).validator(contactSchema).handler(async ({data})=>{
  const env = process.env;
  const preview = env.VERCEL_ENV === "preview";
  const production = env.VERCEL_ENV === "production";
  const test = env.ACE_TEST_RECIPIENT?.trim();
  const recipients = preview ? (test ? [test] : []) : production ? (env.ACE_CONTACT_RECIPIENTS || "").split(",").map(x=>x.trim()).filter(Boolean) : [];
  const from = env.ACE_FROM_EMAIL?.trim();
  const key = env.RESEND_API_KEY?.trim();
  if (!recipients.length || !from || !key || (!preview && !production)) throw new Error("Contact service is temporarily unavailable.");
  if (preview && test?.toLowerCase() !== "info@verdewave.co.uk") throw new Error("Preview email routing is not configured.");
  let reference = crypto.randomUUID().slice(0,8).toUpperCase();
  if (production) {
    const response = await fetch("https://solarsearch-app.vercel.app/api/public/ace-contact",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data),signal:AbortSignal.timeout(12000),cache:"no-store",
    });
    const result = await response.json().catch(()=>({})) as ContactResult;
    if (!response.ok || !result.ok || !result.reference) throw new Error("Could not record your enquiry. Please try again.");
    reference = result.reference;
  }
  const send = async (to:string[],subject:string,body:string,replyTo:string) => {
    const response = await fetch("https://api.resend.com/emails",{
      method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json"},
      body:JSON.stringify({from,to,subject,text:body,reply_to:replyTo}),signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) { const failure = await response.json().catch(()=>({})); const code = typeof failure.name === "string" && /^[a-z_]{1,80}$/.test(failure.name) ? failure.name : "unknown"; console.error("ACE email provider rejected request", response.status, code); throw new Error(preview ? `Preview email delivery failed (${response.status}: ${code}).` : "Email delivery service is temporarily unavailable."); }
  };
  const label = preview ? "[QA] " : "";
  const body = ["Reference: "+reference,"Name: "+data.name,"Email: "+data.email,"Organisation: "+data.organisation,"Type: "+data.enquiryType,"Postcode: "+data.postcode,"","Message:",data.message].join("\n");
  await send(recipients,label+"ACE enquiry "+reference,body,preview ? test! : data.email);
  await send([preview ? test! : data.email],label+"ACE enquiry acknowledgement "+reference,"Thank you for contacting Ashford Community Energy. Your enquiry reference is "+reference+".",preview ? test! : "info@ashfordcommunityenergy.org");
  return {reference};
});
