const camel = (key) => key.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

/** Maps a database row (snake_case) to an entity (camelCase). JSON values are left as they are. */
function toEntity(row) {
  if (!row) return null;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), value]));
}

const toEntities = (rows) => rows.map(toEntity);

module.exports = { toEntity, toEntities };
