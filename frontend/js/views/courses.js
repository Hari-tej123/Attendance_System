import { crudSection } from '../crud.js';
import { badge, h, pageHead } from '../dom.js';
import { ACTIVE, CATEGORIES, categoryName, departmentOptions } from '../options.js';

export function coursesView({ user }) {
  const { add, card } = crudSection({
    noun: 'course', path: '/courses', canManage: user.permissions.includes('courses.manage'), empty: 'No courses match.',
    fields: [
      { name: 'code', label: 'Code' }, { name: 'name', label: 'Name' },
      { name: 'departmentId', label: 'Owning department', type: 'select', options: departmentOptions },
      { name: 'credits', label: 'Credits', type: 'number' },
      { name: 'category', label: 'Usual category', type: 'select', options: CATEGORIES, hint: 'Each registration can count under another category, set by the eligibility rules.' },
      { name: 'description', label: 'Description', optional: true },
      { name: 'isActive', label: 'Active', type: 'checkbox', editOnly: true },
    ],
    filterDefs: [{ name: 'q', label: 'Search', search: 'Code or name' }, { name: 'departmentId', label: 'Department', options: departmentOptions },
      { name: 'category', label: 'Category', options: CATEGORIES }, { name: 'active', label: 'Status', options: ACTIVE }],
    columns: [
      { label: 'Course', cell: (c) => [c.code, h('div', { class: 'muted small' }, c.name)] },
      { label: 'Department', cell: (c) => c.departmentCode }, { label: 'Credits', cell: (c) => c.credits },
      { label: 'Category', cell: (c) => categoryName(c.category) },
      { label: 'Status', cell: (c) => (c.isActive ? badge('Active', 'good') : badge('Inactive', 'bad')) },
    ],
  });
  return [pageHead('Courses', add), card];
}
