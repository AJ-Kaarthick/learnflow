import assert from "node:assert/strict";
import { test } from "node:test";
import {
  flashcardsToAnkiTsv,
  flashcardsToCsv,
  flashcardsToMarkdown,
  quizToMarkdown,
  revisionSessionToMarkdown,
  sanitizeExportFilename,
  summaryToMarkdown,
} from "./markdownExport.js";

test("sanitizeExportFilename strips document extensions, normalizes runs, and caps length", () => {
  assert.equal(sanitizeExportFilename("Lecture_04.pdf"), "lecture-04.md");
  assert.equal(
    sanitizeExportFilename("OS Scheduling & Deadlocks!!.docx", "flashcards", ".tsv"),
    "os-scheduling-deadlocks.tsv"
  );
  assert.equal(sanitizeExportFilename("Unit 2.5 Notes", "export", "csv"), "unit-2-5-notes.csv");

  const longName = "A".repeat(65) + "-tail";
  const result = sanitizeExportFilename(longName, "fallback", "md");
  assert.equal(result.length, 48 + 3);
  assert.ok(!result.startsWith("-"));
  assert.ok(!result.endsWith("-.md"));
});

test("sanitizeExportFilename falls back cleanly when title has no alphanumeric chars", () => {
  assert.equal(sanitizeExportFilename("", "revision-study-sheet", "md"), "revision-study-sheet.md");
  assert.equal(sanitizeExportFilename("!!!...???", "flashcards", "csv"), "flashcards.csv");
  assert.equal(sanitizeExportFilename(null), "learnflow-export.md");
});

test("flashcardsToCsv returns header only for empty list and RFC 4180 escapes fields", () => {
  assert.equal(flashcardsToCsv([]), "Question,Answer\n");

  const csv = flashcardsToCsv([
    {
      question: "What is \"Preemption\", really?",
      answer: "Interrupting a running process,\nline 2",
    },
    {
      question: "Simple question",
      answer: "Simple answer",
    },
  ]);

  assert.equal(
    csv,
    'Question,Answer\n"What is ""Preemption"", really?","Interrupting a running process,\nline 2"\nSimple question,Simple answer\n'
  );
});

test("flashcardsToAnkiTsv emits Anki 2.1.54+ headers, escapes HTML, and neutralizes tabs", () => {
  const tsv = flashcardsToAnkiTsv(
    [
      {
        question: "Compare A < B & C > D\twith tabs",
        answer: "Line 1\nLine 2\r\nLine 3",
      },
    ],
    { documentTitle: "OS_Scheduling.pdf" }
  );

  const lines = tsv.trimEnd().split("\n");
  assert.equal(lines[0], "#separator:tab");
  assert.equal(lines[1], "#html:true");
  assert.equal(lines[2], "#tags column:3");

  const cols = lines[3].split("\t");
  assert.equal(cols.length, 3);
  assert.equal(cols[0], "Compare A &lt; B &amp; C &gt; D with tabs");
  assert.equal(cols[1], "Line 1<br>Line 2<br>Line 3");
  assert.equal(cols[2], "learnflow os-scheduling");
});

test("flashcardsToAnkiTsv omits document tag slug when documentTitle is blank", () => {
  const tsv = flashcardsToAnkiTsv([{ question: "Q1", answer: "A1" }]);
  const lines = tsv.trimEnd().split("\n");
  assert.equal(lines[3], "Q1\tA1\tlearnflow");
});

test("existing summary, flashcards, and quiz markdown exports remain intact", () => {
  assert.equal(summaryToMarkdown({ content: "Key points" }), "# Summary\n\nKey points");
  assert.equal(
    flashcardsToMarkdown([{ question: "Q", answer: "A" }]),
    "# Flashcards\n\n**Q:** Q\n\n**A:** A"
  );
  assert.match(
    quizToMarkdown([
      { question: "Pick one", options: ["First", "Second"], correct_answer_index: 1 },
    ]),
    /\*\*Correct answer:\*\* B/
  );
});

test("revisionSessionToMarkdown formats mixed MCQ/open-ended results, latest attempt, and evidence quotes", () => {
  const md = revisionSessionToMarkdown({
    title: "Midterm Operating Systems Review",
    completed_at: "2026-12-10T10:30:00Z",
    score: 0.5,
    total_questions: 2,
    config: { difficulty: "advanced", mode: "quiz" },
    documents: [
      { document_id: "d1", original_filename: "scheduling.pdf", status: "ready" },
      { document_id: "d2", original_filename: "Archived Document", status: "archived" },
    ],
    questions: [
      {
        id: "q1",
        position: 1,
        question_type: "multiple_choice",
        question_text: "Which scheduler avoids starvation with aging?",
        options: ["FIFO", "Priority with Aging", "SJF"],
        correct_answer: "Priority with Aging",
        source_document_id: "d1",
        source_document_title: "scheduling.pdf",
        evidence_snippet: "Aging gradually increases priority\nof waiting processes.",
        attempts: [
          {
            attempt_number: 1,
            submitted_answer: "FIFO",
            is_correct: false,
            score: 0.0,
          },
          {
            attempt_number: 2,
            submitted_answer: "Priority with Aging",
            correct_answer: "Priority with Aging",
            is_correct: true,
            score: 1.0,
            feedback: "Correct on retry!",
            explanation: "Aging prevents indefinite postponement.",
          },
        ],
      },
      {
        id: "q2",
        position: 2,
        question_type: "open_ended",
        question_text: "Explain thrashing in virtual memory.",
        correct_answer: "Excessive paging activity reducing CPU utilization.",
        source_document_id: null,
        source_document_title: null,
        attempts: [
          {
            attempt_number: 1,
            submitted_answer: "Too many cache misses.",
            is_correct: false,
            score: 0.2,
            feedback: "Distinguish CPU cache misses from page faults.",
          },
        ],
      },
    ],
  });

  assert.match(md, /^# Midterm Operating Systems Review/m);
  assert.match(md, /\*\*Official Final Score:\*\* 50%/);
  assert.match(md, /\*\*Contributing Documents:\*\* scheduling\.pdf, Archived Document \(Archived\)/);
  assert.match(md, /\*\*Performance Tally:\*\* Correct: 1 \/ 2 \| Needs Review: 1 \/ 2/);
  assert.match(md, /## Q1 — Correct/);
  assert.match(md, /- \*\*B\.\*\* Priority with Aging \*\(Your Answer, Correct Answer\)\*/);
  assert.match(md, /\*\*Evaluator Feedback:\*\* Correct on retry!/);
  assert.match(md, /\*\*Explanation:\*\* Aging prevents indefinite postponement\./);
  assert.match(md, /> Aging gradually increases priority\n> of waiting processes\./);
  assert.match(md, /## Q2 — Needs Review/);
  assert.match(md, /\*\*Source:\*\* Archived Document/);
  assert.match(md, /\*\*Your Submitted Response:\*\* Too many cache misses\./);
  assert.match(md, /\*\*Model \/ Reference Answer:\*\* Excessive paging activity reducing CPU utilization\./);
});

test("revisionSessionToMarkdown handles null or sparse sessions without throwing", () => {
  assert.match(revisionSessionToMarkdown(null), /No session details available/);
  const sparse = revisionSessionToMarkdown({
    questions: [{ id: "q1", question_text: "Unattempted question", attempts: [] }],
  });
  assert.match(sparse, /^# Revision Session/m);
  assert.match(sparse, /## Q1 — Needs Review/);
  assert.match(sparse, /Correct: 0 \/ 1 \| Needs Review: 1 \/ 1/);
});
