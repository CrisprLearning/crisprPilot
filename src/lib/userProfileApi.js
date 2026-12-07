import { api } from './api';

const BASE = '/admin/user-profile';

export async function getProfile() {
  const { data } = await api.get(BASE);
  return data;
}

export async function updateProfileName(name) {
  const { data } = await api.put(`${BASE}/update`, { name });
  return data;
}

// The signed-in user's own profile photo: a small square JPEG, PNG or WebP
// (the server checks: 64 to 1024 px a side, at most 200 KB). Both answer with
// the profile, `photoUrl` set or null.
export async function uploadProfilePhoto(blob) {
  const form = new FormData();
  form.append('photo', blob, 'photo.jpg');
  const { data } = await api.post(`${BASE}/photo`, form);
  return data;
}

export async function removeProfilePhoto() {
  const { data } = await api.delete(`${BASE}/photo`);
  return data;
}

export async function changePassword({ currentPassword, newPassword }) {
  const { data } = await api.put(`${BASE}/update-password`, {
    currentPassword,
    newPassword,
  });
  return data;
}
