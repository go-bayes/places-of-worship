// an import updates an existing task but never moves it to another country:
// the country sets the task's date floor, target years and review rules, so
// a country correction is a deliberate administrative change, not a side
// effect of a spreadsheet or static-map upload. a new task and a re-import
// under the same country proceed as before
export function assertImportKeepsCountry(
  existing: { task_id: string; country_code: string },
  incomingCountry: string | undefined,
): void {
  if (incomingCountry === undefined || incomingCountry === existing.country_code) return;
  throw new Error(
    `Task ${existing.task_id} belongs to ${existing.country_code}; an import cannot move it to ${incomingCountry}. Correct a task's country through an administrative change, then import again.`,
  );
}
