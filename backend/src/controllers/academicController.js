const academic = require('../services/academicService');
const external = require('../services/externalService');
const facultyService = require('../services/facultyService');
const importService = require('../services/importService');
const offeringService = require('../services/offeringService');
const registrationService = require('../services/registrationService');
const studentService = require('../services/studentService');
const timetableService = require('../services/timetableService');
const { send, sendPage, crudController } = require('./helpers');

module.exports = {
  programmes: crudController(academic.programmes),
  batches: crudController(academic.batches),
  academicYears: crudController(academic.academicYears),
  semesters: crudController(academic.semesters),
  classrooms: crudController(academic.classrooms),
  classTypes: crudController(academic.classTypes),
  courses: crudController(academic.courses),
  externalCourses: crudController(academic.externalCourses),
  calendar: {
    list: send(async (ctx, { params }) => {
      await academic.semesters.get(ctx, params.id);
      return (await academic.calendar.list(ctx, { semesterId: params.id, page: 1, pageSize: 1000 })).items;
    }),
    create: send((ctx, { params, body }) => academic.calendar.create(ctx, { ...body, semesterId: params.id }), 201),
    update: send((ctx, { params, body }) => academic.calendar.update(ctx, params.id, body)),
    remove: send((ctx, { params }) => academic.calendar.remove(ctx, params.id)),
  },

  students: { ...crudController(studentService), promote: send((ctx, { body }) => studentService.promote(ctx, body)) },
  faculty: crudController(facultyService),
  hods: {
    list: send((ctx) => facultyService.listHods(ctx)),
    assign: send((ctx, { body }) => facultyService.assignHod(ctx, body), 201),
    end: send((ctx, { params }) => facultyService.endHod(ctx, params.id)),
  },

  offerings: {
    ...crudController(offeringService),
    setRules: send((ctx, { params, body }) => offeringService.setRules(ctx, params.id, body.rules)),
    assignFaculty: send((ctx, { params, body }) => offeringService.assignFaculty(ctx, params.id, body), 201),
    endAssignment: send((ctx, { params, body }) => offeringService.endAssignment(ctx, params.id, params.assignmentId, body)),
  },
  registrations: {
    list: sendPage(registrationService.list),
    create: send((ctx, { body }) => registrationService.create(ctx, body), 201),
    update: send((ctx, { params, body }) => registrationService.update(ctx, params.id, body)),
    bulk: send((ctx, { body }) => registrationService.bulk(ctx, body)),
    decide: send((ctx, { params, body }) => registrationService.decide(ctx, params.id, body)),
    withdraw: send((ctx, { params, body }) => registrationService.withdraw(ctx, params.id, body)),
    finalize: send((ctx, { body }) => registrationService.finalize(ctx, body.offeringIds)),
  },
  imports: {
    students: send((ctx, { query }, req) => importService.importStudents(ctx, req.file, query)),
    faculty: send((ctx, { query }, req) => importService.importFaculty(ctx, req.file, query)),
    registrations: send((ctx, { query }, req) => importService.importRegistrations(ctx, req.file, query)),
  },

  timetables: {
    list: send((ctx, { query }) => timetableService.list(ctx, query)),
    get: send((ctx, { params }) => timetableService.get(ctx, params.id)),
    create: send((ctx, { body }) => timetableService.create(ctx, body), 201),
    addSlot: send((ctx, { params, body }) => timetableService.addSlot(ctx, params.id, body), 201),
    updateSlot: send((ctx, { params, body }) => timetableService.updateSlot(ctx, params.id, params.slotId, body)),
    removeSlot: send((ctx, { params, body }) => timetableService.removeSlot(ctx, params.id, params.slotId, body)),
    publish: send((ctx, { params }) => timetableService.publish(ctx, params.id)),
  },

  external: {
    list: sendPage(external.list),
    enrol: send((ctx, { body }) => external.enrol(ctx, body), 201),
    drop: send((ctx, { params }) => external.drop(ctx, params.id)),
    complete: send((ctx, { params, body }) => external.complete(ctx, params.id, body)),
  },

  studentSelf: {
    profile: send((ctx) => studentService.ownProfile(ctx)),
    courses: send((ctx) => registrationService.listOwn(ctx)),
    available: send((ctx) => registrationService.listAvailable(ctx)),
    register: send((ctx, { body }) => registrationService.registerSelf(ctx, body), 201),
    drop: send((ctx, { params }) => registrationService.dropOwn(ctx, params.id)),
    timetable: send((ctx, { query }) => timetableService.forStudent(ctx, query)),
    external: send((ctx) => external.listOwn(ctx)),
  },
  facultySelf: {
    courses: send((ctx) => offeringService.listAssigned(ctx)),
    timetable: send((ctx, { query }) => timetableService.forFaculty(ctx, query)),
  },
};
