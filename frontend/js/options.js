import { api, loadAll } from './api.js';

export const CATEGORIES = [['CORE', 'Core'], ['OPEN_ELECTIVE', 'Open elective'], ['PROFESSIONAL_ELECTIVE', 'Professional elective'],
  ['MINOR', 'Minor'], ['HONORS', 'Honors'], ['NPTEL', 'NPTEL'], ['OTHER', 'Other']];
export const categoryName = (code) => CATEGORIES.find(([c]) => c === code)?.[1] ?? code;
export const termName = ({ term, academicYear }) => `${term === 'ODD' ? 'Odd' : 'Even'} ${academicYear}`;
export const ATTENDANCE = { PRESENT: 'Present', ABSENT: 'Absent', ON_DUTY: 'On duty', EXCUSED: 'Excused' };
export const ACTIVE = [['true', 'Active'], ['false', 'Inactive']];

const active = { active: true };
export const departmentOptions = async () => (await loadAll('/departments', active)).map((d) => [d.id, `${d.code} – ${d.name}`]);
export const programmeOptions = async () => (await loadAll('/programmes', active)).map((p) => [p.id, `${p.departmentCode} ${p.code} – ${p.name}`]);
export const batchOptions = async () => (await loadAll('/batches', active)).map((b) => [b.id, `${b.name} (${b.departmentCode} ${b.programmeCode})`]);
export const yearOptions = async () => (await loadAll('/academic-years')).map((y) => [y.id, y.name]);
export const offeringOptions = async () => (await loadAll('/course-offerings')).map((o) => [o.id, `${o.courseCode}${o.section ? ` (${o.section})` : ''} ${o.courseName}, ${termName(o)}`]);
export const semesterOptions = async () => (await loadAll('/semesters')).map((s) => [s.id, termName(s)]);
export const openSemesterOptions = async () => (await loadAll('/semesters')).filter((s) => s.status !== 'CLOSED').map((s) => [s.id, termName(s)]);
export const courseOptions = async () => (await loadAll('/courses', active)).map((c) => [c.id, `${c.code} – ${c.name}`]);
export const policyOptions = async () => (await api.get('/attendance-policies')).data.filter((p) => p.isActive).map((p) => [p.id, `${p.name} (${p.requiredPercent}%)`]);
export const facultyOptions = async () => (await loadAll('/faculty', { status: 'ACTIVE' })).map((f) => [f.id, `${f.fullName} (${f.departmentCode})`]);
