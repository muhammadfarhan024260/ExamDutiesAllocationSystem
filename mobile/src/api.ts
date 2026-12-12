export type Role = 'coordinator' | 'staff';

export interface User {
  id: number;
  username: string;
  fullName: string;
  role: Role;
}

export interface Staff {
  id: number;
  username: string;
  fullName: string;
  department: string;
  designation: string | null;
  maxDuties: number;
  maxHours: number | null;
  active: boolean;
}

export interface Gap {
  id: number;
  date: string;
  endDate: string;
  allDay: boolean;
  start: string;
  end: string;
  note: string | null;
}

export interface Room {
  id: number;
  name: string;
  capacity: number | null;
}

export interface SessionRoom {
  roomId: number;
  roomName: string;
  invigilators: number;
}

export interface Session {
  id: number;
  courseName: string;
  courseCode: string | null;
  date: string;
  start: string;
  end: string;
  rooms: SessionRoom[];
  invigilatorsRequired: number;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

export async function request<T>(path: string, options: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(typeof data.error === 'string' ? data.error : 'Something went wrong.', res.status);
  }
  return data as T;
}

export const api = {
  login: (username: string, password: string) =>
    request<{ token: string; user: User }>('/auth/login', { method: 'POST', body: { username, password } }),
  me: (token: string) => request<User>('/me', { token }),
};

// The same calls with the signed in person's token attached.
export function makeApi(token: string | null) {
  const call = <T>(path: string, method = 'GET', body?: unknown) => request<T>(path, { method, body, token });
  return {
    myStaff: () => call<Staff>('/me/staff'),

    staffList: () => call<Staff[]>('/staff'),
    staffGet: (id: number) => call<Staff>(`/staff/${id}`),
    staffCreate: (body: Record<string, unknown>) => call<Staff>('/staff', 'POST', body),
    staffUpdate: (id: number, body: Record<string, unknown>) => call<Staff>(`/staff/${id}`, 'PATCH', body),
    gaps: (id: number) => call<Gap[]>(`/staff/${id}/unavailability`),
    gapAdd: (id: number, body: Record<string, unknown>) => call<Gap>(`/staff/${id}/unavailability`, 'POST', body),
    gapRemove: (id: number, gapId: number) => call<void>(`/staff/${id}/unavailability/${gapId}`, 'DELETE'),

    rooms: () => call<Room[]>('/rooms'),
    roomCreate: (body: Record<string, unknown>) => call<Room>('/rooms', 'POST', body),
    roomUpdate: (id: number, body: Record<string, unknown>) => call<Room>(`/rooms/${id}`, 'PATCH', body),
    roomRemove: (id: number) => call<void>(`/rooms/${id}`, 'DELETE'),

    sessions: () => call<Session[]>('/sessions'),
    sessionGet: (id: number) => call<Session>(`/sessions/${id}`),
    sessionCreate: (body: Record<string, unknown>) => call<Session>('/sessions', 'POST', body),
    sessionUpdate: (id: number, body: Record<string, unknown>) => call<Session>(`/sessions/${id}`, 'PATCH', body),
    sessionRemove: (id: number) => call<void>(`/sessions/${id}`, 'DELETE'),
  };
}
