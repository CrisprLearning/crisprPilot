// A submitted form as a PDF, the same file the public forms app gives the
// person who filled it in: this reuses that app's templates and generator, so
// the two never drift apart. Both are loaded only when a PDF is asked for.

// submission: what getSubmission() returns ({ formId, answers, submittedAt }).
export async function downloadSubmissionPdf(submission) {
  const [{ getTemplate }, { generateFormPdf }] = await Promise.all([
    import('../../forms-app/src/formTemplates.js'),
    import('../../forms-app/src/lib/pdf.js'),
  ]);
  const template = getTemplate(submission.formId);
  if (!template) throw new Error('This form has no PDF layout.');

  const values = {};
  submission.answers.forEach((answer) => {
    // A tick box can come back as the text "false", which would read as ticked.
    values[answer.key] = answer.type === 'checkbox' ? answer.value === true || answer.value === 'true' : answer.value;
  });
  await generateFormPdf({
    template,
    values,
    // The console keeps seconds; the generator takes milliseconds.
    submittedAt: submission.submittedAt ? Number(submission.submittedAt) * 1000 : null,
  });
}
