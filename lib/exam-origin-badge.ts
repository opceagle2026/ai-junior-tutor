type QuestionOrigin = { question_text: string; subject: string; tags?: string[] | null };

export function getExamQuestionDisplay(question: QuestionOrigin) {
  const legacy = /^【((?:新增｜)?\d{3} 年國中教育會考・[^】\r\n]+第\s*\d+\s*題)】\s*/u.exec(question.question_text);
  if (legacy) {
    return { label: legacy[1], text: question.question_text.slice(legacy[0].length) };
  }

  const tags = Array.isArray(question.tags) ? question.tags : [];
  if (tags.includes("會員投稿") && tags.includes("已審核")) {
    return { label: tags.includes("新增") ? "新增｜會員投稿（已審核）" : "會員投稿（已審核）", text: question.question_text };
  }
  const year = tags.map((tag) => /^民國(\d{3})年$/u.exec(tag)?.[1]).find(Boolean);
  const number = tags.map((tag) => /^原題題號：(\d{1,3})$/u.exec(tag)?.[1]).find(Boolean);
  const label = tags.includes("原題") && tags.includes("國中教育會考") && year && number
    ? `${tags.includes("新增") ? "新增｜" : ""}${year} 年國中教育會考・${question.subject}第 ${number} 題`
    : null;
  return { label, text: question.question_text };
}
