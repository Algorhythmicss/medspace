import { clinicDayStart } from "@/lib/live-clinic";
import Link from "next/link";
import AttendedVisit from "@/components/live/AttendedVisit";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { db } from "@/lib/db";
import { buildMemoryCard } from "@/lib/memory";
import Briefing from "@/components/Briefing";
import VisitForm from "@/components/VisitForm";
import DoctorRecorder from "@/components/live/DoctorRecorder";
import { liveClinicEnabled } from "@/lib/live-clinic-server";

export const dynamic = "force-dynamic";

export default async function NewVisit({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const todayStart = clinicDayStart();
  const [patient, card, checkin, savedSets] = await Promise.all([
    db.patient.findUnique({
      where: { id },
      include: {
        visits: {
          orderBy: { visitDate: "desc" },
          take: 1,
          include: {
            prescription: {
              include: { items: { orderBy: { sortOrder: "asc" } } },
            },
          },
        },
      },
    }),
    buildMemoryCard(id),
    // Vitals the front desk took at check-in — so the doctor never re-types them.
    db.queueEntry.findFirst({
      where: {
        patientId: id,
        arrivedAt: { gte: todayStart },
        OR: [
          { bpSys: { not: null } },
          { pulse: { not: null } },
          { weight: { not: null } },
          { tempF: { not: null } },
        ],
      },
      orderBy: { arrivedAt: "desc" },
      select: {
        bpSys: true,
        bpDia: true,
        pulse: true,
        weight: true,
        tempF: true,
      },
    }),
    db.prescriptionSet.findMany({
      orderBy: { name: "asc" },
      include: { items: { orderBy: { sortOrder: "asc" } } },
    }),
  ]);
  if (!patient || !card) notFound();

  const lastRxItems =
    patient.visits[0]?.prescription?.items.map((i) => ({
      drugName: i.drugName,
      frequency: i.frequency,
      duration: i.duration ?? undefined,
      instructions: i.instructions ?? undefined,
    })) ?? [];

  const checkinVitals = {
    bpSys: checkin?.bpSys != null ? String(checkin.bpSys) : "",
    bpDia: checkin?.bpDia != null ? String(checkin.bpDia) : "",
    pulse: checkin?.pulse != null ? String(checkin.pulse) : "",
    weight: checkin?.weight != null ? String(checkin.weight) : "",
    tempF: checkin?.tempF != null ? String(checkin.tempF) : "",
  };

  return (
    <div className="mx-auto w-full max-w-[720px] pt-3">
      <header className="mb-3 flex items-center justify-between">
        <Link
          href={`/patients/${patient.id}`}
          aria-label="Back to chart"
          className="-ml-2 rounded-full p-2 text-ink3 transition-opacity active:opacity-60"
        >
          <ChevronLeft size={24} />
        </Link>
        <span className="rounded-full bg-sunk px-3 py-1.5 text-[13px] font-semibold text-ink2">
          New visit
        </span>
      </header>
      <AttendedVisit patientId={id} />

      <div className="mb-5">
        <Briefing
          card={card}
          patientId={patient.id}
          note={patient.stickyNote}
          name={patient.name}
          fileNumber={patient.fileNumber}
        />
      </div>

      {liveClinicEnabled() ? (
        <div className="mb-5">
          <DoctorRecorder
            key={patient.id}
            patientId={patient.id}
            patientName={patient.name}
          />
        </div>
      ) : null}
      <VisitForm
        patientId={patient.id}
        liveClinic={liveClinicEnabled()}
        lastRxItems={lastRxItems}
        checkinVitals={checkinVitals}
        initialSavedSets={savedSets.map((set) => ({
          id: set.id,
          name: set.name,
          advice: set.advice,
          followUpInDays: set.followUpInDays,
          labTasks: set.labTasks,
          items: set.items.map((item) => ({
            drugName: item.drugName,
            frequency: item.frequency,
            duration: item.duration ?? undefined,
            instructions: item.instructions ?? undefined,
          })),
        }))}
      />
    </div>
  );
}
