const statistics = require('../services/statisticsService');
const contextOf = require('../utils/context');
const { ok, pageMeta } = require('../utils/respond');
const { send, sendPage } = require('./helpers');

/** A paged list below a path with an id. */
const sendPageFor = (fn) => async (req, res) => {
  const { items, total } = await fn(contextOf(req), req.valid);
  ok(res, items, { meta: pageMeta(req.valid.query, total) });
};

/** The pages about one student. idOf gives 'me' or the student's id. */
const studentPages = (idOf) => ({
  courses: send((ctx, { params }) => statistics.studentCourses(ctx, idOf(params))),
  course: send((ctx, { params }) => statistics.studentCourse(ctx, idOf(params), params.offeringId)),
  history: sendPageFor((ctx, { params, query }) => statistics.studentHistory(ctx, idOf(params), query)),
  month: send((ctx, { params, query }) => statistics.studentMonth(ctx, idOf(params), query)),
});

module.exports = {
  department: {
    overview: send((ctx, { query }) => statistics.departmentOverview(ctx, query)),
    courses: sendPage(statistics.departmentCourses),
    students: sendPage(statistics.departmentStudents),
    defaulters: sendPage(statistics.departmentDefaulters),
    faculty: sendPage(statistics.departmentFaculty),
  },
  institute: send((ctx, { query }) => statistics.instituteOverview(ctx, query)),
  faculty: send((ctx, { query }) => statistics.facultyOverview(ctx, query)),
  course: send((ctx, { params }) => statistics.courseStatistics(ctx, params.id)),
  courseStudents: sendPageFor((ctx, { params, query }) => statistics.courseStudents(ctx, params.id, query)),
  unsubmitted: sendPage(statistics.listUnsubmitted),
  studentOverview: send((ctx, { query }) => statistics.studentOverview(ctx, query)),
  prediction: send((ctx, { params, query }) => statistics.studentPrediction(ctx, params.offeringId, query)),
  own: studentPages(() => 'me'),
  student: studentPages((params) => params.id),
};
