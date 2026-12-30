// Fictional January 2027 circulars. Each source has one answerable action.
export const day = "2027-01-07";
const documents = [
  [
    "H2",
    "housing-docs",
    "Housing",
    "Hostel application checklist",
    "Attach a student ID and a current enrolment letter to the hostel application.",
    "Upload both files in the Housing portal. Keep the application number for follow-up.",
  ],
  [
    "H3",
    "housing-apply",
    "Housing",
    "Applying for a room",
    "Open Housing → New application, select a room preference and submit the form.",
    "Room allocation is confirmed separately by Housing.",
  ],
  [
    "H4",
    "housing-change",
    "Housing",
    "Room change procedure",
    "Submit a room change request at the residence desk with your current room number and reason.",
    "Stay in the assigned room until Housing confirms a move.",
  ],
  [
    "S1",
    "aid-docs",
    "Scholarships",
    "Scholarship application documents",
    "Include your enrolment letter, latest marksheet and household income certificate.",
    "The scholarship committee reviews each application. A complete file does not guarantee an award.",
  ],
  [
    "S2",
    "aid-close",
    "Scholarships",
    "Scholarship application deadline",
    "Scholarship applications close on 20 January 2027.",
    "Submit the completed file through Student Services. Renewal applications follow a separate schedule.",
    "2027-01-20",
  ],
  [
    "F1",
    "fees-close",
    "Finance",
    "Tuition payment deadline",
    "Spring tuition payments are due on 15 January 2027.",
    "This notice covers tuition only. Residence and transport charges follow separate schedules.",
    "2027-01-15",
  ],
  [
    "F2",
    "fees-receipt",
    "Finance",
    "Downloading a tuition receipt",
    "In Finance → Payment history, select the settled transaction and choose Download receipt.",
    "A receipt appears only after the bank confirms settlement.",
  ],
  [
    "F3",
    "fees-contact",
    "Finance",
    "Finance enquiries",
    "Visit the Finance counter in Administration Hall, room 104, on weekdays from 10 am to 4 pm.",
    "Bring your student ID. Do not share card or bank details in a ticket.",
  ],
  [
    "T1",
    "bus-docs",
    "Transport",
    "Bus pass checklist",
    "Bring your student ID, a passport photo and proof of address to the Transport desk.",
    "First-time applicants must select their boarding stop at the desk.",
  ],
  [
    "T2",
    "bus-close",
    "Transport",
    "Bus pass application deadline",
    "New bus pass applications close on 18 January 2027.",
    "This window covers new passes only. Renewals are handled separately.",
    "2027-01-18",
  ],
  [
    "M1",
    "marks-copy",
    "Examinations",
    "Duplicate marksheets",
    "Request a duplicate marksheet under Exams → Document requests and select the semester.",
    "The examinations office checks your identity before issuing a copy.",
  ],
  [
    "A1",
    "attendance-fix",
    "Academic Office",
    "Attendance corrections",
    "Report an attendance error to the course instructor within three working days of the class.",
    "Include the course code, class date and supporting evidence. The instructor decides the correction.",
  ],
  [
    "R1",
    "course-change",
    "Registrar",
    "Course changes",
    "Use Academics → Add or drop, choose the module and send the change for adviser review.",
    "Your original timetable remains in effect until the change is confirmed.",
  ],
  [
    "R2",
    "course-contact",
    "Registrar",
    "Registrar enquiries",
    "The Registrar desk is in Student Services, room 201, weekdays from 9 am to 3 pm.",
    "Include your ticket number when following up on a registration issue.",
  ],
  [
    "H0",
    "housing-open",
    "Housing",
    "Previous hostel intake",
    "Autumn applications opened on 1 July 2026.",
    "This circular applied only to the autumn intake.",
    null,
    "2026-07-01",
    "2026-08-31",
  ],
];

export function supplement(s) {
  const ids = new Set(s.notices.map((n) => n.id));
  for (const [
    id,
    topic,
    office,
    title,
    passage,
    detail,
    date = null,
    effective = "2027-01-01",
    validUntil = "2027-01-31",
  ] of documents) {
    if (!ids.has(id))
      s.notices.push({
        campus: s.campus,
        id,
        topic,
        office,
        title,
        passage,
        detail,
        date,
        effective,
        validUntil,
        audience: "all",
        version: 1,
      });
  }
  return s;
}

const subjects = [
  [
    "housing",
    "Housing",
    /\b(hostels?|dorms?|rooms?|housing|accommodation|residence)\b/,
  ],
  ["aid", "Scholarships", /scholarship|bursary/],
  ["bus", "Transport", /\bbus\b|transport|shuttle/],
  ["fees", "Finance", /\bfees?\b|tuition|finance|payment/],
  ["attendance", "Academic Office", /attendance/],
  ["marks", "Examinations", /marks? ?sheet|transcript/],
  ["course", "Registration", /regist|enrol|course|module|subject|classes/],
];
const closing =
  /deadline|last (date|day)|clos(e[sd]?|ing)|due( date)?|cut.?off|until when|last chance|by when/;
const actions = [
  ["open", /\b(open(s|ing)?|start(s|ing)?|begin(s|ning)?)\b/],
  [
    "docs",
    /documents?|checklist|paperwork|which files|what (to|should i) (bring|attach)/,
  ],
  ["receipt", /receipt/],
  ["change", /\b(switch|move|shift|change|drop|add|swap)\b/],
  ["fix", /correct|fix|error|wrong|discrepancy/],
  ["copy", /duplicate|copy|replace/],
  ["contact", /contact|where is|office hours|location|visit/],
];
const closeTopics = {
  course: "registration",
  housing: "hostel",
  aid: "aid-close",
  fees: "fees-close",
  bus: "bus-close",
};

// Resolve a single subject and action. An unsupported action must never inherit
// another action's closing date, even if an answer is already cached.
export function resolveQuestion(input) {
  const q = input.toLowerCase().replace(/\s+/g, " ");
  if (
    /scholarship|bursary/.test(q) &&
    /eligib|qualify|approv|can i get|will i get/.test(q)
  )
    return {
      office: "Scholarships",
      reason: "Scholarship staff must review eligibility.",
    };
  if (
    /eligib|disciplin|approv|financial aid|grade|expel|qualify|am i entitled|can i get a scholarship|will i get/.test(
      q,
    )
  )
    return null;
  if (
    !/block|failed|twice|refund|appeal|cancel|deadline|not paid|dispute|penalty|waiver|last year/.test(
      q,
    )
  ) {
    if (
      /marked (?:me )?absent|recorded (?:as )?absent|attendance (?:is )?(?:incorrect|missing)/.test(
        q,
      )
    )
      return { topic: "attendance-fix", office: "Academic Office" };
    if (
      /tuition|fees?|payment/.test(q) &&
      !/hostel|scholarship|transport|bus pass|exam|library|not received|missing/.test(
        q,
      ) &&
      /proof (of|that)|download.*receipt|print.*receipt/.test(q)
    )
      return { topic: "fees-receipt", office: "Finance" };
  }
  if (
    /block|debit|charged|deduct|failed|paid|payment (?:went through|succeeded|confirmed)|twice|not reflected|missing payment/.test(
      q,
    )
  )
    return null;
  const matches = subjects.filter(([, , pattern]) => pattern.test(q));
  if (!matches.length) return null;
  const [subject, office] = matches[0];
  const missing = {
    office,
    reason: "No current notice covers that request. The office will review it.",
  };
  const isClose =
    closing.test(q) ||
    (/when (do|can|must|should) i (register|pay|apply)/.test(q) &&
      /by\b/.test(q));
  if (matches.length > 1) {
    if (
      matches.length !== 2 ||
      matches[1][0] !== "course" ||
      !/hostel registration|bus pass registration|scholarship registration/.test(
        q,
      ) ||
      /course|module| and /.test(q)
    )
      return isClose || /\?/.test(q)
        ? {
            office: "General Helpdesk",
            reason: "Several topics match. Ask about one service at a time.",
          }
        : null;
  }
  if (
    /missed|after (?:the )?(?:deadline|cutoff)|still apply|exception|cancel|withdraw|opt[ -]?out|de-register|deregister|dropping|adding|refund|renew|extend|extension|penalty|\blate\b|\brent\b|mess fee|waiver|appeal|reschedul|reject|reopen|re-open|waitlist|\b202[0-689]\b|next semester|summer|autumn|fall term|winter|previous year|last year|next year/.test(
      q,
    )
  )
    return missing;
  const requested = actions.filter(([, re]) => re.test(q)).map(([a]) => a);
  if (isClose) {
    if (
      subject === "housing" &&
      /allot|maintenance|check.?in|check.?out|move|room change|booking|vacate/.test(
        q,
      )
    )
      return missing;
    if (
      subject === "course" &&
      /exam|event|placement|orientation|workshop|sports|club|graduation/.test(q)
    )
      return missing;
    if (
      subject === "fees" &&
      /install?ment|library|admission|\blate\b|deposit/.test(q)
    )
      return missing;
    if (
      requested.length ||
      !closeTopics[subject] ||
      /payment plan|exam|library|deposit|fine|lost|replacement|documents? only/.test(
        q,
      )
    )
      return missing;
    return { topic: closeTopics[subject], office };
  }
  if (requested.length > 1) return missing;
  let action = requested[0];
  if (!action && /when|what date|last day|time limit/.test(q)) return missing;
  if (
    !action &&
    /how (do|can|to).*apply|where (can|do).*apply|how to submit/.test(q)
  )
    action = "apply";
  if (!action && subject === "marks") return missing;
  if (!action) return null;
  if (action === "contact" && !/registrar|finance/.test(q)) return missing;
  if (action === "change" && subject === "housing" && !/room|dorm/.test(q))
    return missing;
  if (action === "copy" && /transcript/.test(q)) return missing;
  if (action === "receipt" && !/how|where|download|print/.test(q)) return null;
  if (
    action === "change" &&
    /roommate|address|name|password|programme|program|email/.test(q)
  )
    return missing;
  if (action === "change" && !/how|where|procedure|steps|process/.test(q))
    return null;
  const topic = subject + "-" + action;
  return documents.some((row) => row[1] === topic)
    ? { topic, office }
    : missing;
}
