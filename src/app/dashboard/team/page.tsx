import { StaffCard } from "@/components/dashboard/staff-card";

/** Owner-only: the middleware sends staff logins away, and /api/host/staff and its activity route refuse them. */
export default function TeamPage() {
  return <StaffCard />;
}
