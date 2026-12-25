const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** The date in India as YYYY-MM-DD, whatever the server's own time zone. */
const today = () => formatter.format(new Date());

function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// YYYY-MM-DD strings sort in date order.
const later = (a, b) => (a > b ? a : b);

module.exports = { today, addDays, later };
