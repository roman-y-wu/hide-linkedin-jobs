import assert from "node:assert/strict";
import test from "node:test";
import { loadContent, plain } from "./helpers/index.js";

const { jobText } = loadContent(["modules/job-text.js"], ["jobText"]);

const years = (text) =>
  plain(jobText.findYears(text)).map((match) => [match.years, match.level]);

test("years of experience are coloured by how many they are", () => {
  assert.deepEqual(years("3 years of experience"), [[3, "green"]]);
  assert.deepEqual(years("4+ yrs of experience"), [[4, "yellow"]]);
  assert.deepEqual(years("five (5) years of experience"), [[5, "orange"]]);
  assert.deepEqual(years("6-8 years of experience"), [[6, "red"]]);
});

test("years that are not a requirement are left out", () => {
  for (const text of [
    "We have a 25+ year track record in banking",
    "You must be 18 years old",
    "Over the past 5 years our team has grown",
    "With over 20 years of experience, we lead the industry",
  ])
    assert.deepEqual(years(text), [], text);
});

test("matches point at the text they were found in", () => {
  const text = "Pay: $90,000 - $110,000 a year";
  const [match] = plain(jobText.findSalaries(text));
  assert.equal(match.level, "salary");
  assert.equal(text.slice(match.start, match.end), match.text);
  assert.match(match.text, /^\$90,000 - \$110,000/);
});

test("amounts that are not pay are left out", () => {
  assert.deepEqual(plain(jobText.findSalaries("$25,000 million in assets")), []);
});

test("company and people facts are shortened", () => {
  assert.equal(jobText.parseSize("501 - 1000 employees"), "501-1000 employees");
  assert.equal(
    jobText.parseInsight("1 company alumni works here"),
    "1 company alumni",
  );
  assert.equal(jobText.parseOnLinkedIn("543,006 on LinkedIn"), "543K");
  assert.equal(
    jobText.parseHire("Acme hired 22 people from University of Waterloo. See all"),
    "22 from University of Waterloo",
  );
  assert.equal(jobText.parseSize("Software Development"), null);
  // French, with the spaces it uses in numbers
  for (const space of [" ", "\u00a0", "\u202f"]) {
    assert.equal(
      jobText.parseSize(`1${space}001-5${space}000 employés`),
      "1001-5000 employés",
    );
    assert.equal(
      jobText.parseOnLinkedIn(`543${space}006 sur LinkedIn`),
      "543K",
    );
  }
  assert.equal(jobText.parseSize("10,001+ employees"), "10,001+ employees");
});

const found = (text) => plain(jobText.findYears(text)).map((m) => m.years);
const pay = (text) => plain(jobText.findSalaries(text)).map((m) => m.text);

test("the audit's experience examples", () => {
  for (const [text, expected] of [
    ["5+ years program management experience", [5]],
    ["5+ years contract management experience", [5]],
    ["5+ years of operations experience", [5]],
    ["3+ years of service delivery experience", [3]],
    ["5+ years running production systems", [5]],
    ["3+ years of growth marketing experience", [3]],
    ["Minimum 3 years of combined work experience", [3]],
    ["25 years of combined experience", []],
    ["2 year contract position, experience required", []],
    ["2 year contract\nExperience with SQL", []],
    ["10 years of growth", []],
    ["between 5 and 7 years of experience", [5]],
    ["3\u20115 years of experience", [3]],
    ["3\u200b-\u200b5 years of experience", [3]],
    ["3~5 years of experience", [3]],
    ["from 3 up to 5 years of experience", [3]],
    ["5 plus years of experience", [5]],
    ["5 (five) years of experience", [5]],
    ["five (5+) years of experience", [5]],
    ["4+ total years of experience", [4]],
    ["3+ full years of professional experience", [3]],
    ["5yrs experience", [5]],
    ["5+ yrs exp", [5]],
    ["Years of experience: 5+", [5]],
    ["Minimum years of experience: 7", [7]],
    ["Years of experience: 5+ years", [5]],
    ["5+ years of experience - 3 openings", [5]],
    ["eleven years of experience", [11]],
    ["3+ years SQL", [3]],
    ["Must have 3+ years Java, Spring", [3]],
    ["5+ years Python development", [5]],
    ["2+ years people leadership", [2]],
    ["We're looking for someone with 5+ years", [5]],
    ["10+ years profitable", []],
    ["4 weeks vacation after 5+ years", []],
    ["Must be at least 18 years or older", []],
    ["Equity vests over 4 years in line with industry standards", []],
    ["4 weeks vacation, increasing after 5 years with the company", []],
    ["RRSP matching after 1 year of employment", []],
    ["4 year degree in Computer Science required", []],
    ["4 year degree and 3 years of experience", [3]],
    ["Background check covering 7 years", []],
    ["Resided in Canada for at least 5 years required", []],
    ["0-2 years of experience", [0]],
    ["0 to 1 year of experience", [0]],
    ["0 years of experience", []],
    ["Contract: 5+ years of experience in Java", [5]],
    ["Toronto, Contract - 5+ years of Java experience required", [5]],
    ["Assignment: 3 years of experience required", [3]],
    ["Contract: 2 years, experience required", []],
    ["Contract: 2 years\nExperience with Java", []],
    ["5 years of education experience", [5]],
    ["5 years of post-secondary teaching experience", [5]],
    ["At least 5 years education sector experience", [5]],
    ["4 year degree and work experience required", []],
    ["Must pass a background check and have 5 years in accounting", [5]],
    ["Paid time off, and you bring 5 years in sales", [5]],
    ["Vous devez avoir 18 ans", []],
    ["Au moins 5 années d'expérience pertinente", [5]],
    ["5 ans et plus d'expérience", [5]],
  ])
    assert.deepEqual(found(text), expected, text);
});

test("the audit's pay examples", () => {
  for (const [text, expected] of [
    ["The base salary: 98,300-208,300 USD", ["98,300-208,300 USD"]],
    ["80K-100K CAD", ["80K-100K CAD"]],
    ["Pay: 60-75 USD per hour", ["60-75 USD per hour"]],
    ["75K CAD/yr - 100K CAD/yr", ["75K CAD/yr - 100K CAD/yr"]],
    ["90-110K CAD", ["90-110K CAD"]],
    ["$25-30/hr", ["$25-30/hr"]],
    ["$25.50 to 30.75 per hour", ["$25.50 to 30.75 per hour"]],
    ["Pay: $25 to 30 hourly", ["$25 to 30 hourly"]],
    ["$50 to 100 employees", []],
    ["Base salary plus $5,000 annual bonus", ["$5,000"]],
    ["US$5,000 base pay", ["US$5,000"]],
    [
      "Salaire : 90\u00a0000\u00a0$ à 110\u202f000\u00a0$ par année",
      ["90 000 $ à 110 000 $ par année"],
    ],
    ["90,000$ - 110,000$", ["90,000$ - 110,000$"]],
    ["$90 000 - $110 000", ["$90 000 - $110 000"]],
    ["25,50 $/h", ["25,50 $/h"]],
    ["We raised $250K in seed funding", []],
    ["manage budgets of $100,000+", []],
    ["sales quota of $750,000", []],
    ["Tuition reimbursement up to $5,250 per year", []],
    ["$100/month gym", []],
    ["$700/day", ["$700/day"]],
    ["$500 - $700 per day contract rate", ["$500 - $700 per day"]],
    ["$18.00 - $22.00 Hourly", ["$18.00 - $22.00 Hourly"]],
    ["$50 monthly phone allowance", []],
    ["Salary: $90,000(CAD) per year", ["$90,000"]],
    [
      "Salary range: $90,000-$110,000(based on experience)",
      ["$90,000-$110,000"],
    ],
    ["Salary $90,000(plus bonus)", ["$90,000"]],
  ])
    assert.deepEqual(pay(text), expected, text);
});

test("requirements say what they are and point at the text", () => {
  const text = "About you\nFluency in French is required";
  const [match] = plain(jobText.findRequirements(text));
  assert.deepEqual(match, {
    start: 21,
    end: 27,
    text: "French",
    level: "required",
    group: "requirements",
  });
  const both = "French is an asset.\nMust be bilingual in French and English.";
  assert.deepEqual(
    plain(jobText.findRequirements(both)).map((m) => m.level),
    ["required"],
  );
});

test("long text is parsed quickly", () => {
  const start = performance.now();
  for (const piece of ["1", "1 000 ", "90,000 - ", "5+ years of ", "French ", "secret ( "]) {
    const text = piece.repeat(20000 / piece.length);
    jobText.findYears(text);
    jobText.findSalaries(text);
    jobText.findRequirements(text);
  }
  for (const space of [" ", "\u00a0", "\u200b"]) {
    const spaces = space.repeat(1500);
    jobText.findYears(`5${spaces}-5${spaces}x`);
    jobText.findYears(`5${spaces}(5)${spaces}à${spaces}5${spaces}x`);
  }
  assert.ok(performance.now() - start < 2000);
});
