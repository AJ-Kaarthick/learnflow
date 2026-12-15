import {
  formatDate,
  formatPercentageScore,
  getQuestionDocumentTitle,
} from "./revisionState.js";

/**
 * Converts generated learning artifacts into clean Markdown, CSV, or Anki TSV
 * for portable offline export.
 */

function toSlug(value) {
  if (!value || typeof value !== "string") return "";
  const withoutExt = value.trim().replace(/\.[a-z][a-z0-9]{0,5}$/i, "");
  return withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function sanitizeExportFilename(
  title,
  fallback = "learnflow-export",
  extension = "md"
) {
  const safeExt = String(extension || "md").replace(/^\.+/, "") || "md";
  const safeFallback = toSlug(fallback) || "learnflow-export";
  const rawSlug = toSlug(title).slice(0, 48).replace(/-+$/g, "");
  const stem = rawSlug || safeFallback;
  return `${stem}.${safeExt}`;
}

export function summaryToMarkdown(summary) {
  return `# Summary\n\n${summary.content}`;
}

export function flashcardsToMarkdown(flashcards) {
  const cards = (Array.isArray(flashcards) ? flashcards : [])
    .map((card) => `**Q:** ${card.question}\n\n**A:** ${card.answer}`)
    .join("\n\n---\n\n");
  return `# Flashcards\n\n${cards}`;
}

function escapeCsvField(value) {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function flashcardsToCsv(flashcards) {
  const list = Array.isArray(flashcards) ? flashcards : [];
  if (list.length === 0) {
    return "Question,Answer\n";
  }
  const rows = list.map(
    (card) => `${escapeCsvField(card?.question)},${escapeCsvField(card?.answer)}`
  );
  return `Question,Answer\n${rows.join("\n")}\n`;
}

function formatAnkiField(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\t+/g, " ")
    .replace(/\r?\n/g, "<br>");
}

export function flashcardsToAnkiTsv(flashcards, { documentTitle = "" } = {}) {
  const list = Array.isArray(flashcards) ? flashcards : [];
  const docTag = toSlug(documentTitle).slice(0, 48).replace(/-+$/g, "");
  const tags = docTag ? `learnflow ${docTag}` : "learnflow";

  const headers = ["#separator:tab", "#html:true", "#tags column:3"];
  const rows = list.map(
    (card) => `${formatAnkiField(card?.question)}\t${formatAnkiField(card?.answer)}\t${tags}`
  );
  return `${[...headers, ...rows].join("\n")}\n`;
}

export function quizToMarkdown(questions) {
  const items = questions
    .map((question, index) => {
      const optionLines = question.options
        .map((option, optionIndex) => `- ${String.fromCharCode(65 + optionIndex)}. ${option}`)
        .join("\n");
      const correctLetter = String.fromCharCode(65 + question.correct_answer_index);
      return `${index + 1}. ${question.question}\n\n${optionLines}\n\n**Correct answer:** ${correctLetter}`;
    })
    .join("\n\n");
  return `# Quiz\n\n${items}`;
}

function getLatestAttempt(attempts) {
  if (!Array.isArray(attempts) || attempts.length === 0) return null;
  return attempts.reduce((prev, curr) =>
    (curr?.attempt_number ?? 0) > (prev?.attempt_number ?? 0) ? curr : prev
  );
}

export function revisionSessionToMarkdown(session) {
  if (!session || typeof session !== "object") {
    return "# Revision Session\n\nNo session details available.\n";
  }

  const title = session.title || "Revision Session";
  const questions = Array.isArray(session.questions) ? session.questions : [];
  const documents = Array.isArray(session.documents) ? session.documents : [];

  const questionEntries = questions.map((question, qIdx) => {
    const latestAttempt = getLatestAttempt(question?.attempts);
    const isCorrect = latestAttempt
      ? Boolean(latestAttempt.is_correct ?? (latestAttempt.score ?? 0) >= 0.7)
      : false;
    return { question, qIdx, latestAttempt, isCorrect };
  });

  const correctCount = questionEntries.filter((entry) => entry.isCorrect).length;
  const needsReviewCount = questionEntries.length - correctCount;

  const lines = [`# ${title}`, ""];

  if (session.completed_at) {
    lines.push(`- **Completed:** ${formatDate(session.completed_at)}`);
  }
  lines.push(`- **Official Final Score:** ${formatPercentageScore(session.score)}`);
  lines.push(
    `- **Questions Completed:** ${session.total_questions ?? questions.length}`
  );
  lines.push(`- **Difficulty:** ${session.config?.difficulty || "Standard"}`);
  lines.push(`- **Session Mode:** ${session.config?.mode || "Practice"}`);

  if (documents.length > 0) {
    const docNames = documents.map((doc) => {
      const name = doc?.original_filename || "Archived Document";
      const archived =
        doc?.status === "archived" || doc?.original_filename === "Archived Document";
      return archived ? `${name} (Archived)` : name;
    });
    lines.push(`- **Contributing Documents:** ${docNames.join(", ")}`);
  }

  lines.push("");
  lines.push(
    `**Performance Tally:** Correct: ${correctCount} / ${questions.length} | Needs Review: ${needsReviewCount} / ${questions.length}`
  );

  for (const { question, qIdx, latestAttempt, isCorrect } of questionEntries) {
    const number = question?.position || qIdx + 1;
    const statusLabel = isCorrect ? "Correct" : "Needs Review";
    const isMCQ = question?.question_type === "multiple_choice";
    const typeLabel = isMCQ ? "Multiple Choice" : "Open Ended";
    const docTitle = getQuestionDocumentTitle(question);

    lines.push("");
    lines.push(`## Q${number} — ${statusLabel}`);
    lines.push(`**Source:** ${docTitle} · **Type:** ${typeLabel}`);
    lines.push("");
    lines.push(question?.question_text || "");

    const userAnswer =
      latestAttempt?.submitted_answer || latestAttempt?.selected_option_text || "";
    const modelAnswer =
      latestAttempt?.correct_answer || question?.correct_answer || "";

    if (isMCQ && Array.isArray(question?.options) && question.options.length > 0) {
      lines.push("");
      question.options.forEach((option, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        const markers = [];
        if (userAnswer && userAnswer === option) {
          markers.push("Your Answer");
        }
        if (modelAnswer && modelAnswer === option) {
          markers.push("Correct Answer");
        }
        const suffix = markers.length > 0 ? ` *(${markers.join(", ")})*` : "";
        lines.push(`- **${letter}.** ${option}${suffix}`);
      });
    } else if (!isMCQ) {
      if (userAnswer) {
        lines.push("");
        lines.push(`**Your Submitted Response:** ${userAnswer}`);
      }
      if (modelAnswer) {
        lines.push("");
        lines.push(`**Model / Reference Answer:** ${modelAnswer}`);
      }
    }

    if (latestAttempt?.feedback) {
      lines.push("");
      lines.push(`**Evaluator Feedback:** ${latestAttempt.feedback}`);
    }

    const explanation = latestAttempt?.explanation || question?.explanation;
    if (explanation) {
      lines.push("");
      lines.push(`**Explanation:** ${explanation}`);
    }

    if (question?.evidence_snippet) {
      lines.push("");
      lines.push("**Source Evidence:**");
      const quoteLines = String(question.evidence_snippet)
        .split(/\r?\n/)
        .map((line) => `> ${line}`);
      lines.push(...quoteLines);
    }
  }

  return `${lines.join("\n")}\n`;
}
