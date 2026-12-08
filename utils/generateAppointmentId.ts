import { nanoid } from "nanoid";

export function generateAppointmentId(): string {
  return `APT-${nanoid(12)}`;
}
