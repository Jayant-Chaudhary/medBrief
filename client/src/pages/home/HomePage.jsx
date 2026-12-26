import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePatientContext } from '../../context/PatientContext';
import ActionBanner from '../../components/home/ActionBanner';
import VitalsCard from '../../components/home/VitalsCard';
import AppointmentCard from '../../components/home/AppointmentCard';
import PregnancyMilestoneCard from '../../components/home/PregnancyMilestoneCard';
import HomeMetricsCard from '../../components/home/HomeMetricsCard';
import FindClinicModal from '../../components/clinics/FindClinicModal';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Skeleton } from '../../components/ui/Skeleton';
import { EmptyState } from '../../components/ui/EmptyState';
import { CalendarPlus, HeartHandshake, Mic, MessageCircle, MapPin } from 'lucide-react';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function HomePage() {
  const { profile, appointments, activeAppointment, selectAppointment, loading, error, refresh } =
    usePatientContext();
  const [clinicModalOpen, setClinicModalOpen] = useState(false);

  if (loading) {
    return (
      <div className="p-5 space-y-6">
        <Skeleton className="h-12 w-3/4 rounded-lg" />
        <Skeleton className="h-40 w-full rounded-card" />
        <Skeleton className="h-48 w-full rounded-card" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-8">
        <Card className="p-8 text-center">
          <h2 className="font-bold text-lg text-ink mb-2">Could not load your details</h2>
          <p className="text-ink-soft">{error.message}</p>
        </Card>
      </div>
    );
  }

  const firstName = profile?.fullName?.split(' ')[0] ?? 'there';

  return (
    <div className="py-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <header className="mb-8 flex justify-between items-center gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold text-ink mb-2">
            {greeting()}, {firstName}
          </h1>
          <Link to="/profile" className="text-sm font-medium text-primary hover:underline">
            Keep your details up to date →
          </Link>
        </div>
        <div className="w-16 h-16 shrink-0 bg-primary text-white rounded-full flex items-center justify-center font-bold text-2xl shadow-sm">
          {firstName.charAt(0).toUpperCase()}
        </div>
      </header>

      <ActionBanner />

      <section className="mt-6">
        <PregnancyMilestoneCard dueDateString={profile?.due_date || profile?.dueDate} />
      </section>

      <section className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Link
          to="/checkin"
          className="rounded-card bg-raised border border-ink-soft/15 p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="w-10 h-10 rounded-full bg-primary-light text-primary flex items-center justify-center shrink-0">
            <HeartHandshake size={19} />
          </div>
          <div>
            <p className="font-bold text-sm text-ink">Prenatal Check-Ins</p>
            <p className="text-xs text-ink-soft">Weekly review & quick pulse</p>
          </div>
        </Link>
        <Link
          to="/community"
          className="rounded-card bg-raised border border-ink-soft/15 p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <MessageCircle size={19} />
          </div>
          <div>
            <p className="font-bold text-sm text-ink">Peer Community</p>
            <p className="text-xs text-ink-soft">Anonymous support & care inbox</p>
          </div>
        </Link>
        <Link
          to="/consult-audio"
          className="rounded-card bg-raised border border-ink-soft/15 p-4 flex items-center gap-3 hover:border-primary/40 transition-colors"
        >
          <div className="w-10 h-10 rounded-full bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
            <Mic size={19} />
          </div>
          <div>
            <p className="font-bold text-sm text-ink">Join Visit Audio</p>
            <p className="text-xs text-ink-soft">Enter 6-digit doctor code</p>
          </div>
        </Link>
      </section>

      <section className="mt-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-lg font-bold text-ink mb-1">Upcoming appointments</h2>
            <p className="text-sm text-ink-soft">
              Select one to check in for it, or to choose which reports it can see.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setClinicModalOpen(true)}>
            <MapPin size={15} className="mr-1.5" /> Find a clinic / Request visit
          </Button>
        </div>

        {appointments.upcoming.length === 0 ? (
          <EmptyState
            icon={<CalendarPlus size={22} />}
            title="No upcoming appointments"
            description="Search verified clinics nearby and request a visit, or wait for your clinic to schedule one."
            action={
              <Button size="sm" onClick={() => setClinicModalOpen(true)}>
                <MapPin size={15} className="mr-1.5" /> Find a clinic / Request appointment
              </Button>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {appointments.upcoming.map((appointment) => (
              <AppointmentCard
                key={appointment.id}
                appointment={appointment}
                isSelected={appointment.id === activeAppointment?.id}
                onSelect={selectAppointment}
              />
            ))}
          </div>
        )}
      </section>

      {appointments.past.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-bold text-ink mb-4">Past visits</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {appointments.past.map((appointment) => (
              <AppointmentCard
                key={appointment.id}
                appointment={appointment}
                isSelected={appointment.id === activeAppointment?.id}
                onSelect={selectAppointment}
              />
            ))}
          </div>
        </section>
      )}

      <section className="mt-8 space-y-6">
        <HomeMetricsCard />
        <VitalsCard />
      </section>

      <FindClinicModal
        open={clinicModalOpen}
        onClose={() => setClinicModalOpen(false)}
        onRequested={refresh}
      />
    </div>
  );
}
