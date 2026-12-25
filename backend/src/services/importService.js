const { pool, withTransaction } = require('../config/db');
const { batches, semesters } = require('../repositories/academicRepositories');
const departments = require('../repositories/departmentRepository');
const faculty = require('../repositories/facultyRepository');
const imports = require('../repositories/importRepository');
const offerings = require('../repositories/offeringRepository');
const students = require('../repositories/studentRepository');
const users = require('../repositories/userRepository');
const audit = require('./auditService');
const { ensureReference } = require('./crudService');
const facultyService = require('./facultyService');
const engine = require('./registrationEngine');
const studentService = require('./studentService');
const userService = require('./userService');
const rows = require('../validators/importRows');
const { AppError, conflict } = require('../utils/errors');
const { readRows } = require('../utils/spreadsheet');

const EVERYTHING = { page: 1, pageSize: 10000 };

/** Collects errors by row, so everything wrong with a file is reported at once. */
class RowErrors {
  constructor() { this.list = []; }
  /** Names the column as it is in the file, such as roll_number. */
  add(row, field, code, message) {
    const column = field?.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`) ?? null;
    this.list.push({ row, field: column, code, message });
  }
  has(row) { return this.list.some((e) => e.row === row); }
  sorted() { return this.list.sort((a, b) => a.row - b.row); }
}

function checkFormat(parsed, schema, errors) {
  return parsed.flatMap(({ row, values }) => {
    const result = schema.safeParse(values);
    if (result.success) return [{ row, ...result.data }];
    result.error.issues.forEach((i) => errors.add(row, i.path.join('.'), 'INVALID', i.message));
    return [];
  });
}

/** Reports values that appear twice in the file or already exist. */
function checkUnique(items, field, existing, errors) {
  const taken = new Set(existing);
  const firstRow = new Map();
  for (const item of items) {
    const value = item[field];
    if (taken.has(value)) errors.add(item.row, field, 'ALREADY_EXISTS', `${value} already exists`);
    else if (firstRow.has(value)) errors.add(item.row, field, 'REPEATED', `${value} is also in row ${firstRow.get(value)}`);
    else firstRow.set(value, item.row);
  }
}

/**
 * Shared flow: all rows are saved or none. With dryRun, or when any row has an error, nothing is
 * saved. A refused import is still noted, with its errors.
 */
async function run(ctx, { kind, file, dryRun, totalRows, errors, save }) {
  const note = (client, status) => imports.record(client, {
    instituteId: ctx.user.instituteId, kind, fileName: file.originalname.slice(0, 255), status, totalRows,
    rowErrors: errors.sorted(), createdBy: ctx.user.id,
  });
  let result = {};
  if (!errors.list.length) {
    try {
      result = await withTransaction(async (client) => {
        const saved = await save(client);
        if (errors.list.length) throw new AppError(409, 'IMPORT_INVALID', '');
        await note(client, 'IMPORTED');
        await audit.record(client, ctx, {
          action: `${kind}_IMPORTED`, entityType: 'import', newValue: { fileName: file.originalname, rows: totalRows },
        });
        return saved;
      }, { dryRun });
    } catch (err) {
      if (err.code !== 'IMPORT_INVALID') throw err;
    }
  }
  if (errors.list.length) {
    await note(pool, 'INVALID');
    if (!dryRun) throw conflict('IMPORT_INVALID', `Nothing was imported: ${errors.list.length} problem(s) found.`, errors.sorted());
  }
  return { totalRows, dryRun, errors: errors.sorted(), credentials: dryRun ? [] : result.credentials ?? [] };
}

/** Generates logins a few at a time: password hashing is slow on purpose. */
async function withPasswords(items, dryRun) {
  if (dryRun) return items.map((item) => ({ ...item, password: null, passwordHash: 'dry run' }));
  const result = [];
  for (let i = 0; i < items.length; i += 4) {
    const chunk = items.slice(i, i + 4);
    result.push(...await Promise.all(chunk.map(async (item) => ({ ...item, ...await userService.newTemporaryPassword() }))));
  }
  return result;
}

const credential = (idName) => (item) => ({ id: item[idName], fullName: item.fullName, email: item.email, temporaryPassword: item.password });

async function importStudents(ctx, file, { dryRun }) {
  const { instituteId } = ctx.user;
  const errors = new RowErrors();
  const parsed = await readRows(file.buffer, rows.students);
  const items = checkFormat(parsed, rows.students.schema, errors);
  checkUnique(items, 'rollNumber', (await students.findByRollNumbers(pool, instituteId, items.map((i) => i.rollNumber))).map((s) => s.rollNumber), errors);
  checkUnique(items, 'email', await users.existingEmails(pool, items.map((i) => i.email)), errors);

  const key = (...parts) => parts.join('|');
  const all = (await batches.list(pool, instituteId, { ...EVERYTHING, active: true })).items;
  const batchByKey = new Map(all.map((b) => [key(b.departmentCode, b.programmeCode, b.admissionYear), b]));
  const pattern = await students.rollNumberPattern(pool, instituteId);
  for (const item of items) {
    const batch = batchByKey.get(key(item.departmentCode, item.programmeCode, item.admissionYear));
    if (!batch) {
      errors.add(item.row, 'admissionYear', 'NOT_FOUND', `No active batch ${item.departmentCode} ${item.programmeCode} ${item.admissionYear}`);
      continue;
    }
    item.batchId = batch.id;
    if (item.currentSemesterNo > batch.durationSemesters) errors.add(item.row, 'semester_no', 'INVALID', `This programme has ${batch.durationSemesters} semesters`);
    if (pattern && !new RegExp(pattern).test(item.rollNumber)) errors.add(item.row, 'rollNumber', 'INVALID', 'Does not match the institute format');
  }
  const ready = errors.list.length ? [] : await withPasswords(items, dryRun);
  return run(ctx, {
    kind: 'STUDENTS', file, dryRun, totalRows: parsed.length, errors,
    async save(client) {
      for (const item of ready) await studentService.createIn(client, ctx, item, item);
      return { credentials: ready.map(credential('rollNumber')) };
    },
  });
}

async function importFaculty(ctx, file, { dryRun }) {
  const { instituteId } = ctx.user;
  const errors = new RowErrors();
  const parsed = await readRows(file.buffer, rows.faculty);
  const items = checkFormat(parsed, rows.faculty.schema, errors);
  checkUnique(items, 'facultyCode', await faculty.existingCodes(pool, instituteId, items.map((i) => i.facultyCode)), errors);
  checkUnique(items, 'email', await users.existingEmails(pool, items.map((i) => i.email)), errors);
  const all = (await departments.list(pool, instituteId, { ...EVERYTHING, active: true })).items;
  const byCode = new Map(all.map((d) => [d.code, d.id]));
  for (const item of items) {
    item.departmentId = byCode.get(item.departmentCode);
    if (!item.departmentId) errors.add(item.row, 'departmentCode', 'NOT_FOUND', `No active department ${item.departmentCode}`);
  }
  const ready = errors.list.length ? [] : await withPasswords(items, dryRun);
  return run(ctx, {
    kind: 'FACULTY', file, dryRun, totalRows: parsed.length, errors,
    async save(client) {
      for (const item of ready) await facultyService.createIn(client, ctx, item, item);
      return { credentials: ready.map(credential('facultyCode')) };
    },
  });
}

function findOffering(item, list, errors) {
  const found = list.filter((o) => o.courseCode === item.courseCode
    && (!item.section || o.section === item.section) && (!item.departmentCode || o.departmentCode === item.departmentCode));
  if (found.length === 1) return found[0].id;
  if (!found.length) errors.add(item.row, 'courseCode', 'NOT_FOUND', `No matching offering of ${item.courseCode} this semester`);
  else errors.add(item.row, 'courseCode', 'AMBIGUOUS', `${item.courseCode} has ${found.length} offerings; add section or department_code`);
  return null;
}

/** Uses the same path as every other registration, so all the same rules apply. */
async function importRegistrations(ctx, file, { dryRun, semesterId }) {
  const errors = new RowErrors();
  const semester = await ensureReference(pool, ctx, { repository: semesters, label: 'semester' }, 'semesterId', semesterId);
  if (semester.status === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
  const parsed = await readRows(file.buffer, rows.registrations);
  const items = checkFormat(parsed, rows.registrations.schema, errors);
  const list = await offerings.findForImport(pool, semesterId);
  const byRoll = new Map((await students.findByRollNumbers(pool, ctx.user.instituteId, items.map((i) => i.rollNumber))).map((s) => [s.rollNumber, s.id]));
  for (const item of items) {
    item.offeringId = findOffering(item, list, errors);
    item.studentId = byRoll.get(item.rollNumber);
    if (!item.studentId) errors.add(item.row, 'rollNumber', 'NOT_FOUND', `No student ${item.rollNumber}`);
  }
  // Rows that are fine so far are tried as well, so capacity and eligibility show up in one go.
  const usable = items.filter((item) => !errors.has(item.row));
  const attempt = async (client) => {
    const { problems } = await engine.register(client, ctx, usable, { source: 'IMPORT' });
    problems.forEach((p) => errors.add(usable[p.index].row, null, p.code, p.message));
    return {};
  };
  if (errors.list.length && usable.length) await withTransaction(attempt, { dryRun: true });
  return run(ctx, { kind: 'REGISTRATIONS', file, dryRun, totalRows: parsed.length, errors, save: attempt });
}

module.exports = { importStudents, importFaculty, importRegistrations };
