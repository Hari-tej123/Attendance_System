const { students } = require('../../scripts/demoPeople');

const given = students.map((s) => s.fullName.split(' ')[0]);
const surnames = students.map((s) => s.fullName.split(' ')[1]);

/** A fictional full name for the nth person of a test, different for the first 4,000 or so. */
const nameOf = (n) => `${given[n % given.length]} ${surnames[(n + Math.floor(n / given.length)) % surnames.length]}`;

module.exports = { nameOf };
