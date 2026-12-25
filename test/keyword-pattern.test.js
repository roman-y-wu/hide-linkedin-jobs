import assert from "node:assert/strict";
import test from "node:test";
import { loadContent, loadRuntime, readExtensionFile } from "./helpers/index.js";

const { keywordPattern: content } = loadContent(
  ["modules/keyword-pattern.js"],
  ["keywordPattern"],
);
const { keywordPattern: popup } = await loadRuntime(
  "modules/keyword-pattern.js",
);

const matches = (keyword, text, title) => {
  const result = content.matches(keyword, { text, title });
  assert.equal(popup.matches(keyword, { text, title }), result, keyword);
  return result;
};

test("plain text matches whole words and ignores case", () => {
  assert.ok(matches("intern", "Senior Intern"));
  assert.ok(!matches("intern", "International"));
  assert.ok(matches("C++", "C++ developer"));
  assert.ok(matches("C#", "Senior C# developer"));
  assert.ok(matches(".NET", ".NET developer"));
  assert.ok(matches("développé", "Produit DÉVELOPPÉ ici"));
  assert.ok(!matches("caf", "café"));
});

test("plain text allows other spaces and accent forms, not line breaks", () => {
  assert.ok(matches("software engineer", "Software\u00a0 Engineer"));
  assert.ok(matches("étudiant", "Étudiant en droit".normalize("NFD")));
  assert.ok(matches("étudiant".normalize("NFD"), "Étudiant en droit"));
  assert.ok(!matches("analyst lead", "Analyst\nLead Bank"));
});

test("plain keywords that were working regex source keep matching", () => {
  assert.ok(matches("part.time", "Part-time cashier"));
  assert.ok(matches("junior|senior", "Senior analyst"));
  assert.ok(matches("sales (rep|manager)", "Sales manager"));
});

test("/pattern/flags is a regex", () => {
  assert.ok(matches("/^sr\\./i", "SR. Analyst"));
  assert.ok(!matches("/^sr\\./", "SR. Analyst"));
  // A g or y regex must not continue from its last match
  for (let i = 0; i < 3; i++) assert.ok(matches("/analyst/g", "analyst"));
});

test("title: looks only at the title", () => {
  assert.ok(matches("title:manager", "Reports to a lead", "Product Manager"));
  assert.ok(matches("title: /^product/i", "", "Product Manager"));
  assert.ok(!matches("title:manager", "Reports to a manager", "Analyst"));
  assert.ok(!matches("title:manager", "Product Manager", undefined));
});

test("keywords that cannot work match nothing and never throw", () => {
  for (const keyword of ["", " ", "title:", "/(/", "/a/x", "title:/[/i"]) {
    assert.ok(!matches(keyword, "a ( / anything", "a ( / anything"), keyword);
    assert.notEqual(content.validate(keyword), "", keyword);
  }
});

test("content and popup agree on what is valid", () => {
  for (const keyword of [
    ...["intern", "C++", "(", "a|b", "/a+/gi", "title:C++", "title:/b/"],
    ...["", "title:", "/(/", "/a/x", "/a/uv", "title:/[/i"],
  ])
    assert.equal(content.validate(keyword), popup.validate(keyword), keyword);
  assert.equal(content.validate("C++"), "");
});

test("keywords that hide every job or freeze the page are refused", () => {
  const validate = (keyword) => {
    const error = content.validate(keyword);
    assert.equal(popup.validate(keyword), error, keyword);
    return error;
  };
  for (const keyword of ["Sales |", "C*", "/a|/", "/.*/", "title:/^/", "/\\w/"])
    assert.match(validate(keyword), /every job/, keyword);
  for (const keyword of ["/^(\\w+\\s?)+$/", "(a+)+", "/((a)+)*/", "/([^)]{2,})+x/"])
    assert.match(validate(keyword), /freeze/, keyword);
  for (const keyword of [
    ...["C++", "C#", ".NET", "Sr.", "(US)", "sales (rep|manager)", "R&D"],
    ...["/part[\\s-]?time/i", "/(?:senior|lead)+/", "/\\(.+\\)+/", "/^.{0,20}$/"],
    ...["/^(?!.*remote)/i", "/(foo.*)?bar/", "title:/^senior\\b/i"],
  ])
    assert.equal(validate(keyword), "", keyword);
});

test("content and popup have the same code", () => {
  const code = (file) =>
    readExtensionFile(file).match(/const keywordPattern[^]*?\n\}\)\(\);/)[0];
  assert.equal(
    code("content/modules/keyword-pattern.js"),
    code("runtime/modules/keyword-pattern.js"),
  );
});
