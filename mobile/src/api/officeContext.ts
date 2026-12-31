import { api } from './client';
import { API_URL } from '../config';
import { tokens } from './tokens';

export type OfficeContextResult = {
  status: 'ok' | 'none' | 'pending' | 'choose';
  offices: any[];
};

/** Select an explicit active Super Agent profile; never guess among multiple offices. */
export async function ensureOfficeContext(selectedOfficeId?: number): Promise<OfficeContextResult> {
  const roles: any = await api.get('/auth/roles');
  const list: any[] = Array.isArray(roles?.availableRoles) ? roles.availableRoles : [];
  const offices = list.filter((r) => r.roleType === 'super_agent' && r.switchable);
  const allOfficeRoles = list.filter((r) => r.roleType === 'super_agent');
  if (allOfficeRoles.length === 0) return { status: 'none', offices: [] };
  if (offices.length === 0) return { status: 'pending', offices: [] };

  const me: any = await api.get('/auth/me');
  const activeId = Number(me?.activeContext?.accountRoleId);
  const activeOffice = offices.find((r) => Number(r.accountRoleId) === activeId);
  if (!selectedOfficeId && me?.activeContext?.roleType === 'super_agent' && activeOffice) {
    return { status: 'ok', offices: [] };
  }

  const selected = selectedOfficeId
    ? offices.find((r) => Number(r.accountRoleId) === Number(selectedOfficeId))
    : offices.length === 1 ? offices[0] : null;
  if (!selected) return { status: 'choose', offices };

  if (activeId !== Number(selected.accountRoleId)) {
    const res = await fetch(API_URL + '/auth/switch-role', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-kentexa-client': 'app',
        ...(tokens.access ? { Authorization: 'Bearer ' + tokens.access } : {}),
      },
      body: JSON.stringify({ accountRoleId: Number(selected.accountRoleId) }),
    });
    const body: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('Ofisi haikufunguka (' + res.status + '): ' + (body?.message || 'jaribu tena'));
    const refresh = res.headers.get('x-kentexa-refresh');
    if (refresh) await tokens.setRefresh(refresh);
    if (body?.accessToken) await tokens.setAccess(body.accessToken);
  }
  return { status: 'ok', offices: [] };
}
