import { predict } from "./classifier.js";

// Synthetic evaluation prompts, separate from the training corpus.
const prompts = {
  payment: [
    "My tuition was taken twice",
    "Bank shows a deduction from my account",
    "Where can I find the fee receipt?",
    "Fees not showing",
    "I see a duplicate transaction",
    "How can I check the refund status?",
    "My card got charged but I see an outstanding balance",
    "I have paid yet the portal says otherwise",
    "I was billed twice",
    "Please check my payment",
    "The bank took money",
    "My transaction has failed again",
    "The fee was debited and registration is blocked",
    "I cannot pay tuition",
    "My balance is wrong",
  ],
  registration: [
    "How do I drop a course?",
    "My timetable looks wrong",
    "Help with enrolment",
    "The class I want is full",
    "Why does the registrar page show an error?",
    "Cannot register this semester",
    "Please change my section",
    "How do I add a subject?",
    "Enrollment is not working",
    "Registration is unavailable",
    "I have a clash between classes",
    "How can I change modules?",
    "Subject selection failed",
    "I cannot see a course",
    "How can I switch sections?",
  ],
  housing: [
    "I need a new dorm",
    "My hostel application is pending",
    "Accommodation help",
    "Can you change my roommate?",
    "Room allotment is missing",
    "My residence hall needs maintenance",
    "I want to move into a dorm room",
    "My hostel room is too small",
    "Is housing available?",
    "Where can I collect my dormitory key?",
    "Hostel application rejected",
    "How do I switch rooms?",
    "I need somewhere to stay",
    "Can you check my housing assignment?",
    "When does the hostel open?",
  ],
  unclear: [
    "Please assist",
    "Are my grades final?",
    "Am I eligible for a fee waiver?",
    "Can I get financial aid for tuition?",
    "Need a transcript",
    "Are applications open?",
    "I need a bus pass",
    "My scholarship payment is delayed",
    "Should I approve registration?",
    "Where is the library?",
    "I have a disciplinary issue in my dorm",
    "Can someone call me?",
    "I have questions about fees and registration",
    "My account is locked",
    "The cafeteria is closed",
  ],
};
// Preserve the original routing baseline for comparison.
function baseline(text) {
  const payment = /\b(fee|fees|paid|payment|debited|charged)\b/i.test(text);
  const reg = /\b(registration|registrar|enrolment|enrollment)\b/i.test(text);
  if (
    /\b(eligib\w*|disciplin\w*|financial aid|grade|approve|refund approval)\b/i.test(
      text,
    )
  )
    return "unclear";
  if (payment && reg)
    return /debit|paid|charged|payment/i.test(text) && /block/i.test(text)
      ? "payment"
      : "unclear";
  return payment ? "payment" : reg ? "registration" : "unclear";
}
let total = 0,
  correct = 0,
  original = 0;
for (const [expected, rows] of Object.entries(prompts)) {
  for (const text of rows) {
    total++;
    const { issue } = predict(text);
    if (issue === expected) correct++;
    else console.log({ text, expected, issue });
    if (baseline(text) === expected) original++;
  }
}
console.log({ total, correct, original });
