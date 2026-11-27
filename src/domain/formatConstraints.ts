/** What the --constraints table shows of one row (spec 017). */
export interface ConstraintRow {
  id: number;
  active: boolean;
  source: string;
  phrase: string;
  postId: number | null;
  note: string | null;
  createdAt: Date;
}

export function formatConstraints(rows: readonly ConstraintRow[]): string {
  if (rows.length === 0) return "No constraints.";
  const lines = rows.map((row) =>
    [
      `#${row.id}`.padEnd(5),
      (row.active ? "on" : "off").padEnd(3),
      row.source.padEnd(4),
      (row.postId === null ? "-" : `post #${row.postId}`).padEnd(10),
      row.createdAt.toISOString().slice(0, 10),
      row.phrase.padEnd(32),
      row.note ?? "",
    ]
      .join(" ")
      .trimEnd(),
  );
  return [...lines, `${rows.length} constraints.`].join("\n");
}
