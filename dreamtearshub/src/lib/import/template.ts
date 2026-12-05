import ExcelJS from "exceljs";
import { DATE_FMT } from "@/lib/excel";
import { IMPORT_MAX_ROWS } from "@/lib/import/read";
import type { ImportSpec } from "@/lib/import/specs";

const DARK = "FF141414";
const VALIDATED_ROWS = 1000;

export async function buildTemplate(spec: ImportSpec, lookups: Record<string, string[]>) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MKT Manager";
  workbook.created = new Date();

  const data = workbook.addWorksheet("Dữ liệu", { views: [{ state: "frozen", ySplit: 1 }] });
  const guide = workbook.addWorksheet("Hướng dẫn");
  const lists = workbook.addWorksheet("Danh sách", { state: "hidden" });

  data.columns = spec.columns.map((c) => ({
    header: c.required ? `${c.header} *` : c.header,
    key: c.key,
    width: c.width,
    style:
      c.format === "text" ? { numFmt: "@" } : c.format === "date" ? { numFmt: DATE_FMT } : c.format === "number" ? { numFmt: "#,##0" } : {},
  }));
  const header = data.getRow(1);
  header.height = 22;
  header.alignment = { vertical: "middle" };
  spec.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.required ? "FFB42318" : DARK } };
    cell.note = c.hint;
  });

  let listCol = 0;
  spec.columns.forEach((c, i) => {
    const values = c.options === "lookup" ? (lookups[c.key] ?? []) : c.options;
    if (!values || values.length === 0) return;
    listCol++;
    const letter = lists.getColumn(listCol).letter;
    lists.getCell(`${letter}1`).value = c.header;
    values.forEach((v, r) => (lists.getCell(`${letter}${r + 2}`).value = v));
    const strict = c.options !== "lookup";
    const validation: ExcelJS.DataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`'Danh sách'!$${letter}$2:$${letter}$${values.length + 1}`],
      showErrorMessage: strict,
      errorStyle: "warning",
      errorTitle: c.header,
      error: "Giá trị không có trong danh sách.",
    };
    for (let r = 2; r <= VALIDATED_ROWS + 1; r++) data.getRow(r).getCell(i + 1).dataValidation = validation;
  });

  guide.columns = [
    { header: "Cột", key: "header", width: 22 },
    { header: "Bắt buộc", key: "required", width: 10 },
    { header: "Cách nhập", key: "hint", width: 60 },
    { header: "Giá trị hợp lệ", key: "options", width: 50 },
    { header: "Ví dụ", key: "example", width: 24 },
  ];
  for (const c of spec.columns) {
    const options = c.options === "lookup" ? (lookups[c.key] ?? []) : (c.options ?? []);
    guide.addRow({
      header: c.header,
      required: c.required ? "Có" : "",
      hint: c.hint,
      options: options.slice(0, 30).join(", "),
      example: c.example ?? "",
    });
  }
  const guideHeader = guide.getRow(1);
  guideHeader.font = { bold: true, color: { argb: "FFFFFFFF" } };
  guideHeader.fill = { type: "pattern", pattern: "solid", fgColor: { argb: DARK } };
  guide.getColumn("hint").alignment = { wrapText: true, vertical: "top" };
  guide.getColumn("options").alignment = { wrapText: true, vertical: "top" };

  guide.addRow([]);
  const notes = [
    `Điền dữ liệu vào sheet "Dữ liệu", mỗi dòng một ${spec.title}. Giữ nguyên dòng tiêu đề; cột tô đỏ là bắt buộc.`,
    `Tối đa ${spec.maxRows ?? IMPORT_MAX_ROWS} dòng và 5 MB mỗi lần nhập.`,
    ...spec.notes,
  ];
  for (const note of notes) {
    const row = guide.addRow([`• ${note}`]);
    guide.mergeCells(row.number, 1, row.number, 5);
    row.getCell(1).alignment = { wrapText: true };
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
