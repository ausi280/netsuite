import type { PeopleforceEmployeeRow } from '../repositories/peopleforceEmployeeRepository';
import type { PeopleforceLeaveRequestRow } from '../repositories/peopleforceLeaveRequestRepository';

type Ref = { id?: number | null; name?: string | null } | null | undefined;

/** Shape of one /employees?status=all row, confirmed live (termination_* only on terminated staff). */
export interface RawPeopleforceEmployee {
  id: number;
  active?: boolean;
  employee_number?: string | null;
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  email?: string | null;
  gender?: string | null;
  gender_id?: number | null;
  date_of_birth?: string | null;
  hired_on?: string | null;
  probation_ends_on?: string | null;
  termination_effective_on?: string | null;
  termination_type_id?: number | null;
  termination_reason_id?: number | null;
  position?: Ref;
  job_level?: Ref;
  employment_type?: Ref;
  location?: Ref;
  division?: Ref;
  department?: Ref;
  reporting_to?: Ref;
  created_at?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
}

/** Shape of one /leave_requests row, confirmed live. */
export interface RawPeopleforceLeaveRequest {
  id: number;
  employee_id?: number | null;
  leave_type_id?: number | null;
  leave_type?: string | null;
  state?: string | null;
  amount?: string | null;
  hours?: string | null;
  tracking_time_in?: string | null;
  starts_on?: string | null;
  ends_on?: string | null;
  comment?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  leave_type_policy?: { name?: string | null; activity_type?: string | null } | null;
  [key: string]: unknown;
}

const str = (value: unknown): string | null => (value === null || value === undefined || value === '' ? null : String(value));

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** PeopleForce dates are plain YYYY-MM-DD - kept as text so the date column gets no timezone shift. */
const day = (value: unknown): string | null => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);

const ts = (value: unknown): Date | null => {
  if (typeof value !== 'string') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

export function mapPeopleforceEmployee(raw: RawPeopleforceEmployee): PeopleforceEmployeeRow {
  return {
    peopleforce_id: raw.id,
    employee_number: str(raw.employee_number),
    first_name: str(raw.first_name),
    middle_name: str(raw.middle_name),
    last_name: str(raw.last_name),
    full_name: str(raw.full_name),
    email: str(raw.email),
    active: raw.active === undefined ? null : Boolean(raw.active),
    gender_id: num(raw.gender_id),
    gender_name: str(raw.gender),
    date_of_birth: day(raw.date_of_birth),
    hired_on: day(raw.hired_on),
    probation_ends_on: day(raw.probation_ends_on),
    termination_effective_on: day(raw.termination_effective_on),
    termination_type_id: num(raw.termination_type_id),
    termination_reason_id: num(raw.termination_reason_id),
    position_id: num(raw.position?.id),
    position_name: str(raw.position?.name),
    job_level_name: str(raw.job_level?.name),
    employment_type_name: str(raw.employment_type?.name),
    location_id: num(raw.location?.id),
    location_name: str(raw.location?.name),
    division_id: num(raw.division?.id),
    division_name: str(raw.division?.name),
    department_id: num(raw.department?.id),
    department_name: str(raw.department?.name),
    reporting_to_id: num(raw.reporting_to?.id),
    created_at_pf: ts(raw.created_at),
    updated_at_pf: ts(raw.updated_at),
    // avatar_url is a signed link that expires in 24h - not worth keeping.
    raw_data: JSON.stringify({ ...raw, avatar_url: undefined }),
  };
}

export function mapPeopleforceLeaveRequest(raw: RawPeopleforceLeaveRequest): PeopleforceLeaveRequestRow {
  const comment = str(raw.comment);
  return {
    peopleforce_id: raw.id,
    employee_id: num(raw.employee_id),
    leave_type_id: num(raw.leave_type_id),
    leave_type_name: str(raw.leave_type),
    policy_name: str(raw.leave_type_policy?.name),
    activity_type: str(raw.leave_type_policy?.activity_type),
    state: str(raw.state),
    amount: num(raw.amount),
    hours: num(raw.hours),
    tracking_time_in: str(raw.tracking_time_in),
    starts_on: day(raw.starts_on),
    ends_on: day(raw.ends_on),
    comment: comment && comment.length > 2000 ? comment.slice(0, 2000) : comment,
    created_at_pf: ts(raw.created_at),
    updated_at_pf: ts(raw.updated_at),
    raw_data: JSON.stringify(raw),
  };
}
