import type { XlsxCell } from "./xlsx";

export interface PaperTable {
  readonly head: readonly string[];
  readonly rows: readonly (readonly XlsxCell[])[];
}

/** The tables of a printed paper; the same tables make the rows of its Excel file. */
export function PaperTables({ tables }: { readonly tables: readonly PaperTable[] }) {
  return tables.map((table, i) => (
    <table key={i}>
      <thead>
        <tr>
          {table.head.map((text, at) => (
            <th key={at} scope="col">
              {text}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, at) => (
          <tr key={at}>
            {row.map((value, column) => (
              <td key={column}>{value ?? "–"}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ));
}
