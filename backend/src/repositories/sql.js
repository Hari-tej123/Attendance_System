const { toEntities } = require('../models/rowMapper');

/** Collects query parameters: p.add(value) returns its placeholder. */
class Params {
  constructor() { this.values = []; }
  add(value) {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

const likePattern = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

/** A case-insensitive search over several columns, or null when there is nothing to search. */
function searchCondition(p, columns, q) {
  if (!q) return null;
  const placeholder = p.add(likePattern(q));
  return `(${columns.map((c) => `${c} ILIKE ${placeholder}`).join(' OR ')})`;
}

const allOf = (conditions) => conditions.filter(Boolean).join(' AND ') || 'TRUE';

/** Runs a paged query with its total. */
async function pagedQuery(db, { select, from, where, orderBy, params, page, pageSize }) {
  const { rows: [{ n }] } = await db.query(`SELECT count(*) AS n FROM ${from} WHERE ${where}`, params.values);
  const limit = params.add(pageSize);
  const offset = params.add((page - 1) * pageSize);
  const { rows } = await db.query(
    `SELECT ${select} FROM ${from} WHERE ${where} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`, params.values);
  return { items: toEntities(rows), total: n };
}

/**
 * Limits offerings (alias o) to those a user may see: everything, their department's as HOD, or
 * those they are assigned to. `scope` comes from accessService.
 */
function offeringScope(p, scope) {
  if (scope.all) return null;
  return `(o.department_id = ANY(${p.add(scope.departmentIds)}::bigint[]) OR EXISTS (
    SELECT 1 FROM faculty_assignments fa WHERE fa.offering_id = o.id AND fa.faculty_id = ${p.add(scope.facultyId)}
      AND (fa.end_date IS NULL OR fa.end_date > ${p.add(scope.today)}::date)))`;
}

module.exports = { Params, searchCondition, allOf, pagedQuery, offeringScope };
