const { toEntity } = require('../models/rowMapper');
const { Params, searchCondition, allOf, pagedQuery } = require('./sql');

/**
 * Queries shared by simple reference tables. Every name here comes from code, never from a request.
 *   table, alias t     the table written to
 *   from, select       the read query, for joined names
 *   institute          the column holding the institute
 *   ownsInstitute      true if the table itself has institute_id
 *   columns            { field: column } that can be written
 *   filters            { field: column } that lists can be filtered by
 */
module.exports = function createCrudRepository({
  table, from = `${table} t`, select = 't.*', institute = 't.institute_id', ownsInstitute = false,
  columns, filters = {}, search = [], orderBy,
}) {
  async function list(db, instituteId, { q, page, pageSize, ...wanted }) {
    const p = new Params();
    const where = allOf([
      `${institute} = ${p.add(instituteId)}`,
      ...Object.entries(filters).filter(([f]) => wanted[f] !== undefined).map(([f, col]) => `${col} = ${p.add(wanted[f])}`),
      searchCondition(p, search, q),
    ]);
    return pagedQuery(db, { select, from, where, orderBy, params: p, page, pageSize });
  }

  async function findById(db, instituteId, id, { lock = false } = {}) {
    const { rows } = await db.query(
      `SELECT ${select} FROM ${from} WHERE ${institute} = $1 AND t.id = $2 ${lock ? 'FOR UPDATE OF t' : ''}`,
      [instituteId, id]);
    return toEntity(rows[0]);
  }

  async function create(db, instituteId, values) {
    const p = new Params();
    const fields = Object.keys(columns).filter((f) => values[f] !== undefined);
    const names = fields.map((f) => columns[f]);
    const placeholders = fields.map((f) => p.add(values[f]));
    if (ownsInstitute) {
      names.push('institute_id');
      placeholders.push(p.add(instituteId));
    }
    const { rows } = await db.query(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING id`, p.values);
    return rows[0].id;
  }

  async function update(db, id, values) {
    const p = new Params();
    const sets = Object.keys(columns).filter((f) => values[f] !== undefined).map((f) => `${columns[f]} = ${p.add(values[f])}`);
    if (sets.length) await db.query(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ${p.add(id)}`, p.values);
  }

  return { list, findById, create, update, fields: Object.keys(columns) };
};
