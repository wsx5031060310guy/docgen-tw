/** Stable field ordering keeps the same filled form's id after a tab reload. */
export function submissionContent(input: {
  templateId: string;
  values: Record<string, string>;
  recipientName?: string | null;
  recipientEmail?: string | null;
  autoMilestones?: boolean | null;
}): string {
  const values = Object.fromEntries(Object.entries(input.values).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify({
    templateId: input.templateId,
    values,
    recipientName: input.recipientName ?? null,
    recipientEmail: input.recipientEmail ?? null,
    autoMilestones: input.autoMilestones ?? null,
  });
}
