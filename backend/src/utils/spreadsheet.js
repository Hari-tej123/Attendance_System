const { parse } = require('csv-parse/sync');
const ExcelJS = require('exceljs');
const { badRequest } = require('./errors');

const unreadable = (message) => badRequest('UNREADABLE_FILE', message);
const headerKey = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');

function cellText(cell) {
  if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
  return cell.text.trim();
}

async function readExcel(buffer) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw unreadable('This Excel file cannot be read. Save it as .xlsx and try again.');
  }
  const sheet = workbook.worksheets[0];
  const lines = [];
  sheet?.eachRow((row, number) => {
    const cells = [];
    row.eachCell({ includeEmpty: true }, (cell, column) => { cells[column - 1] = cellText(cell); });
    lines.push({ row: number, cells: Array.from(cells, (c) => c ?? '') });
  });
  return lines;
}

function readCsv(buffer) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return parse(text, { bom: true, info: true, trim: true, relax_column_count: true, skip_empty_lines: true })
      .map(({ record, info }) => ({ row: info.lines, cells: record }));
  } catch {
    throw unreadable('This file is not a valid CSV file (UTF-8) or Excel .xlsx file.');
  }
}

/**
 * Reads a CSV or .xlsx file into [{ row, values }], where row is the line number people see.
 * The first line must hold the column names; empty lines are skipped.
 */
async function readRows(buffer, { required, optional = [], maxRows }) {
  const isExcel = buffer.subarray(0, 2).toString() === 'PK';
  const [header, ...lines] = isExcel ? await readExcel(buffer) : readCsv(buffer);
  const names = (header?.cells ?? []).map(headerKey);
  const missing = required.filter((name) => !names.includes(name));
  if (missing.length) throw unreadable(`Missing column(s): ${missing.join(', ')}.`);
  const known = [...required, ...optional];
  const unknown = names.filter((name) => name && !known.includes(name));
  if (unknown.length) throw unreadable(`Unknown column(s): ${unknown.join(', ')}.`);
  const rows = lines
    .filter(({ cells }) => cells.some((c) => c !== ''))
    .map(({ row, cells }) => ({
      row,
      values: Object.fromEntries(names.map((name, i) => [name, cells[i]]).filter(([name, value]) => name && value !== undefined && value !== '')),
    }));
  if (!rows.length) throw unreadable('The file has no data rows.');
  if (rows.length > maxRows) throw unreadable(`The file has ${rows.length} rows; the limit is ${maxRows}.`);
  return rows;
}

module.exports = { readRows };
