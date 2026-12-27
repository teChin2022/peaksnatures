import { notFound, redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { BookingScreen } from "./booking-screen";
import { getAdminBooking } from "./data";

export default async function AdminBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !(await isAdmin(user.id))) redirect("/");

  const detail = await getAdminBooking((await params).id);
  if (!detail) notFound();
  return <BookingScreen detail={detail} />;
}
