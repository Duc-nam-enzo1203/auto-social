import ExcelJS from "exceljs";

export type ExcelColumn<T> = {
  header: string;
  width?: number;
  value: (row: T) => string | number | Date | null | undefined;
  numFmt?: string;
};

/** Excel stores dates without a zone and ExcelJS writes UTC, so shift to the server's local wall clock (00:00 VN would otherwise show as the previous day). */
function wallClock(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
}

/** A bold summary row below the data; cells are keyed by column header. */
export type FooterRow = Record<string, string | number | null>;

export async function buildWorkbook<T>(sheetName: string, columns: ExcelColumn<T>[], rows: T[], footer: FooterRow[] = []) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MKT Manager";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map((c, i) => ({
    header: c.header,
    key: `c${i}`,
    width: c.width ?? Math.max(12, c.header.length + 4),
    style: c.numFmt ? { numFmt: c.numFmt } : undefined,
  }));

  for (const row of rows) {
    const record: Record<string, unknown> = {};
    columns.forEach((c, i) => {
      const value = c.value(row);
      record[`c${i}`] = value instanceof Date ? wallClock(value) : (value ?? "");
    });
    sheet.addRow(record);
  }

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF141414" } };
  header.alignment = { vertical: "middle" };
  header.height = 22;
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } };

  if (footer.length) {
    sheet.addRow({});
    for (const f of footer) {
      const record: Record<string, unknown> = {};
      columns.forEach((c, i) => {
        if (c.header in f) record[`c${i}`] = f[c.header] ?? "";
      });
      const row = sheet.addRow(record);
      row.font = { bold: true };
      row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F3F3" } };
    }
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function excelResponse(buffer: Buffer, fileBase: string, { stamp = true } = {}) {
  const fileName = stamp ? `${fileBase}-${new Date().toISOString().slice(0, 10)}.xlsx` : `${fileBase}.xlsx`;
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "cache-control": "no-store",
    },
  });
}

export const MONEY_FMT = '#,##0" ₫"';
export const DATE_FMT = "dd/mm/yyyy";
