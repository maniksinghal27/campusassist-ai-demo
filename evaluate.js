import { predict, keywordBaseline } from "./classifier.js";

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
// Additional synthetic cases are reported separately from the original 60.
const challenge = {
  payment: [
    "bank deducted my tuition twice",
    "the fee receipt never came",
    "charged twice for the same semester",
    "payment went through but registration is blocked",
    "tuition txn faild",
    "paisa cut gaya, payment pending",
  ],
  registration: [
    "can't drop either of my courses",
    "where did my modules go",
    "can't enrol due to a clash",
    "my class section disappeared",
    "subject change nahi ho raha",
    "I can't regster this semester",
  ],
  housing: [
    "accommodation allotment pls help",
    "is my dorm assignment done",
    "need a roommate switch",
    "water leak at residence hall",
    "hostel room nahi mila",
    "key lost for my room",
  ],
  unclear: [
    "payment made and registration is not blocked",
    "will my scholarship be approved",
    "why did my grades change",
    "lost my laptop",
    "my grades and hostel fees look off",
    "help please!",
  ],
};

// Regression cases derived from observed failure modes, not a blind holdout.
const boundary = {
  payment: [
    "My payment went through but I cannot register",
    "Paid but unable to register",
    "I was charged but can't enrol",
  ],
  registration: [
    "I cannot register for a course",
    "Unable to enrol for classes",
    "My course registration failed",
  ],
  housing: [
    "My accommodation needs maintenance",
    "Roommate issue in my dorm",
    "Hostel allotment missing",
  ],
  unclear: [
    "I have not paid and cannot register",
    "My payment went through and I can register",
    "Is my registration blocked if my payment failed?",
  ],
};
export function evaluate(set, classify) {
  const errors = [];
  const classes = Object.keys(set);
  const confusion = Object.fromEntries(
    classes.map((k) => [k, Object.fromEntries(classes.map((v) => [v, 0]))]),
  );
  let total = 0,
    correct = 0,
    wrongOffice = 0,
    deferred = 0,
    assigned = 0;
  for (const [expected, rows] of Object.entries(set)) {
    for (const text of rows) {
      const { issue } = classify(text);
      total++;
      confusion[expected][issue]++;
      if (issue !== "unclear") assigned++;
      if (issue === expected) correct++;
      else {
        if (issue === "unclear") deferred++;
        else wrongOffice++;
        errors.push({ text, expected, issue });
      }
    }
  }
  const precision = assigned ? (assigned - wrongOffice) / assigned : null;
  const coverage = total ? assigned / total : 0;
  return {
    total,
    correct,
    assigned,
    wrongOffice,
    deferred,
    precision,
    coverage,
    confusion,
    errors,
  };
}
export function comparison() {
  return Object.entries({
    Original: prompts,
    Challenge: challenge,
    Regression: boundary,
  }).flatMap(([name, set]) =>
    [
      ["Keyword overlap", keywordBaseline],
      ["TF-IDF", predict],
    ].map(([method, score]) => ({ name, method, ...evaluate(set, score) })),
  );
}
if (import.meta.main) {
  const rows = comparison();
  if (process.argv.includes("--json")) console.log(JSON.stringify(rows));
  else {
    console.log(
      "Synthetic routing only · same training vocabulary, labels and policy rules",
    );
    console.table(rows.map(({ confusion, errors, ...metrics }) => metrics));
    for (const row of rows) {
      console.log(row.name, row.method, "· expected rows, predicted columns");
      console.table(row.confusion);
      console.table(row.errors);
    }
  }
}
