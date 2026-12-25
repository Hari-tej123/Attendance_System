import { api, ApiError } from '../api.js';
import { field, form, input, toast } from '../dom.js';

export function passwordView({ onChanged }) {
  return form({
    submit: 'Change password',
    block: true,
    async onSubmit(data) {
      const { confirm, ...body } = Object.fromEntries(data);
      if (confirm !== body.newPassword) {
        throw new ApiError(400, {
          code: 'VALIDATION_ERROR', message: 'The new passwords do not match.',
          details: [{ field: 'confirm', message: 'Type the same password again' }],
        });
      }
      const { data: user } = await api.post('/auth/change-password', body);
      toast('Password changed.');
      onChanged(user);
    },
  },
  field('Current password', input('currentPassword', { type: 'password', autocomplete: 'current-password' })),
  field('New password', input('newPassword', { type: 'password', autocomplete: 'new-password' }), { hint: 'At least 10 characters.' }),
  field('Repeat new password', input('confirm', { type: 'password', autocomplete: 'new-password' })));
}
