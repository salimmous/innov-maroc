import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  ActivityType,
  AppointmentLifecycleStatus,
  PriorityLevel,
  Prisma,
  SessionStatus,
  TaskType,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { IdentityService } from './identity.service';
import { FollowUpService } from './followup.service';
import { OutboxService } from '../jobs/jobs.module';

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identityService: IdentityService,
    private readonly followUpService: FollowUpService,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  private async nextCode(prefix: string, countFn: () => Promise<number>): Promise<string> {
    return this.prisma.nextDocumentReference(prefix, countFn);
  }

  private casablancaHourToUtcDate(day: Date, casaHour: number): Date {
    // Africa/Casablanca runs at UTC+1 year-round (standard WET/WEST +01:00)
    // Derive exact timezone offset dynamically via Intl so Ramadan changes also map accurately
    const probeUtc = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), casaHour, 0, 0));
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Casablanca',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(probeUtc);
    const localHourAtProbe = Number(parts.find((p) => p.type === 'hour')?.value ?? casaHour);
    const offsetHours = localHourAtProbe - casaHour;
    return new Date(probeUtc.getTime() - offsetHours * 3600 * 1000);
  }

  /**
   * Computes conflict-free 1-hour business slots in Africa/Casablanca working hours (09:00-17:00)
   * against existing Appointments and Trainer TrainingSessions for the given employee.
   */
  async checkEmployeeAvailability(employeeUserId: string, fromDate?: string) {
    const base = fromDate ? new Date(fromDate) : new Date(Date.now() + 24 * 3600 * 1000);
    const windowEnd = new Date(base.getTime() + 7 * 24 * 3600 * 1000);

    const [existingAppointments, empUser] = await Promise.all([
      this.prisma.appointment.findMany({
        where: {
          organizerId: employeeUserId,
          status: {
            in: [
              AppointmentLifecycleStatus.PROPOSED,
              AppointmentLifecycleStatus.CONFIRMED,
              AppointmentLifecycleStatus.RESCHEDULED,
            ],
          },
          scheduledStartAt: { gte: base, lte: windowEnd },
        },
        select: { scheduledStartAt: true, scheduledEndAt: true },
      }),
      this.prisma.user.findUnique({
        where: { id: employeeUserId },
        select: { email: true },
      }),
    ]);

    const trainerSessions = empUser?.email
      ? await this.prisma.trainingSession.findMany({
          where: {
            deletedAt: null,
            status: { not: SessionStatus.CANCELLED },
            trainer: { email: { equals: empUser.email, mode: 'insensitive' }, deletedAt: null },
            startDate: { lte: windowEnd },
            endDate: { gte: base },
          },
          select: { startDate: true, endDate: true },
        })
      : [];

    const slots: Array<{ startIso: string; endIso: string; labelFr: string }> = [];
    const candidateHours = [10, 14, 16];

    for (let dayOffset = 0; dayOffset < 5 && slots.length < 4; dayOffset++) {
      const day = new Date(base.getTime() + dayOffset * 24 * 3600 * 1000);
      const dow = day.getUTCDay();
      if (dow === 0 || dow === 6) continue;

      for (const hour of candidateHours) {
        if (slots.length >= 4) break;
        const start = this.casablancaHourToUtcDate(day, hour);
        const end = new Date(start.getTime() + 60 * 60 * 1000);
        if (start.getTime() <= Date.now()) continue;

        const overlapsApt = existingAppointments.some((apt) => {
          if (!apt.scheduledStartAt || !apt.scheduledEndAt) return false;
          return start < apt.scheduledEndAt && end > apt.scheduledStartAt;
        });
        const overlapsSession = trainerSessions.some(
          (ses) => start <= ses.endDate && end >= ses.startDate,
        );

        if (!overlapsApt && !overlapsSession) {
          slots.push({
            startIso: start.toISOString(),
            endIso: end.toISOString(),
            labelFr: `${start.toISOString().slice(0, 10)} a ${String(hour).padStart(2, '0')}:00 (Heure Casablanca)`,
          });
        }
      }
    }

    return {
      employeeUserId,
      timezone: 'Africa/Casablanca',
      availableSlots: slots,
      microsoftCalendarSyncState: process.env.MS_GRAPH_CLIENT_ID
        ? 'OAUTH_CONFIGURED'
        : 'LOCAL_AVAILABILITY_ONLY',
    };
  }

  async listAppointmentRequests(status?: AppointmentLifecycleStatus) {
    return this.prisma.appointmentRequest.findMany({
      where: status ? { status } : {},
      include: {
        identity: { select: { id: true, reference: true, displayName: true } },
        customer: { select: { id: true, customerCode: true, displayName: true } },
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, email: true } },
        appointments: true,
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    });
  }

  async listAppointments(status?: AppointmentLifecycleStatus, customerId?: string) {
    return this.prisma.appointment.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(customerId ? { customerId } : {}),
      },
      include: {
        request: true,
        identity: { select: { id: true, reference: true, displayName: true } },
        customer: { select: { id: true, customerCode: true, displayName: true } },
        organizer: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Proposes scheduling slots for an AppointmentRequest (status becomes PROPOSED, NEVER auto-CONFIRMED).
   */
  async proposeSlotsForRequest(
    requestId: string,
    input: {
      organizerId?: string;
      proposedSlots?: Array<{ startIso: string; endIso: string }>;
      locationOrLink?: string;
      title?: string;
    },
    actorUserId: string,
  ) {
    const req = await this.prisma.appointmentRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new NotFoundException('Appointment request not found');

    const organizerId = input.organizerId || req.assignedEmployeeId || actorUserId;
    const availability = await this.checkEmployeeAvailability(
      organizerId,
      req.preferredDate?.toISOString(),
    );
    const slots = input.proposedSlots?.length ? input.proposedSlots : availability.availableSlots;

    const aptRef = await this.nextCode('APT', () => this.prisma.appointment.count());
    const appointment = await this.prisma.appointment.create({
      data: {
        reference: aptRef,
        requestId: req.id,
        identityId: req.identityId,
        customerId: req.customerId,
        contactId: req.contactId,
        leadId: req.leadId,
        organizerId,
        title: input.title || `Rendez-vous ${req.requestedType} - ${req.companyName}`,
        appointmentType: req.requestedType,
        status: AppointmentLifecycleStatus.PROPOSED,
        proposedSlotsJson: slots as unknown as Prisma.InputJsonValue,
        locationOrLink:
          input.locationOrLink || 'Visioconference Microsoft Teams / Bureaux Casablanca',
      },
    });

    await this.prisma.appointmentRequest.update({
      where: { id: req.id },
      data: { status: AppointmentLifecycleStatus.PROPOSED, assignedEmployeeId: organizerId },
    });

    await this.identityService.appendTimelineEvent({
      identityId: req.identityId,
      customerId: req.customerId,
      leadId: req.leadId,
      eventCategory: 'APPOINTMENT',
      eventType: 'SLOTS_PROPOSED',
      title: `Proposition de creneaux envoyee (${appointment.reference})`,
      description: `${slots.length} creneau(x) propose(s) a ${req.companyName}. En attente de confirmation.`,
      actorUserId,
    });

    return { appointment, proposedSlots: slots };
  }

  /**
   * Confirms an Appointment ONLY once an agreed start and end timestamp are explicitly provided.
   */
  async confirmAppointment(
    appointmentId: string,
    input: {
      scheduledStartAt: string;
      scheduledEndAt?: string;
      locationOrLink?: string;
      notes?: string;
    },
    actorUserId?: string,
  ) {
    if (!input.scheduledStartAt) {
      throw new BadRequestException(
        'Agreed scheduledStartAt date and time are required to confirm an appointment',
      );
    }

    const start = new Date(input.scheduledStartAt);
    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException('Invalid scheduledStartAt timestamp');
    }
    const end = input.scheduledEndAt
      ? new Date(input.scheduledEndAt)
      : new Date(start.getTime() + 60 * 60 * 1000);
    if (end <= start) {
      throw new BadRequestException('scheduledEndAt must be after scheduledStartAt');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const apt = await tx.appointment.findUnique({ where: { id: appointmentId } });
      if (!apt) throw new NotFoundException('Appointment not found');

      if (apt.organizerId) {
        const conflict = await tx.appointment.findFirst({
          where: {
            id: { not: apt.id },
            organizerId: apt.organizerId,
            status: { in: [AppointmentLifecycleStatus.CONFIRMED, AppointmentLifecycleStatus.RESCHEDULED] },
            scheduledStartAt: { lt: end },
            scheduledEndAt: { gt: start },
          },
          select: { reference: true },
        });
        if (conflict) {
          throw new BadRequestException(
            `Organizer already has overlapping confirmed appointment ${conflict.reference}`,
          );
        }
      }

      const saved = await tx.appointment.update({
        where: { id: apt.id },
        data: {
          status: AppointmentLifecycleStatus.CONFIRMED,
          scheduledStartAt: start,
          scheduledEndAt: end,
          confirmedAt: new Date(),
          ...(input.locationOrLink ? { locationOrLink: input.locationOrLink } : {}),
          ...(input.notes ? { meetingNotes: input.notes } : {}),
        },
        include: { organizer: { select: { id: true, firstName: true, lastName: true } } },
      });

      if (apt.requestId) {
        await tx.appointmentRequest.update({
          where: { id: apt.requestId },
          data: { status: AppointmentLifecycleStatus.CONFIRMED },
        });
      }

      await tx.task.create({
        data: {
          title: `Preparation RDV confirme : ${saved.title}`,
          description: `Date convenue : ${start.toISOString()} (${saved.locationOrLink})`,
          taskType: TaskType.MEETING,
          priority: PriorityLevel.HIGH,
          assigneeId: saved.organizerId,
          dueAt: new Date(Math.max(Date.now(), start.getTime() - 2 * 3600 * 1000)),
          customerId: saved.customerId,
          leadId: saved.leadId,
        },
      });

      await tx.activity.create({
        data: {
          type: ActivityType.MEETING,
          summary: `Rendez-vous ${saved.reference} confirme pour le ${start.toISOString().slice(0, 16).replace('T', ' ')}`,
          actorUserId: actorUserId || null,
          customerId: saved.customerId,
          leadId: saved.leadId,
          contactId: saved.contactId,
          opportunityId: saved.opportunityId,
        },
      });

      if (this.outbox) {
        await this.outbox.enqueue(
          {
            aggregateType: 'Appointment',
            aggregateId: saved.id,
            eventType: 'APPOINTMENT_CONFIRMED',
            idempotencyKey: `appointment-confirmed:${saved.id}`,
            destination: 'NATIVE_AUTOMATION',
            payload: {
              appointmentId: saved.id,
              reference: saved.reference,
              scheduledStartAt: start.toISOString(),
              customerId: saved.customerId,
              leadId: saved.leadId,
              ownerId: saved.organizerId,
            },
          },
          tx,
        );
      }

      return saved;
    });

    await this.followUpService.stopActiveFollowUps({
      identityId: updated.identityId,
      customerId: updated.customerId,
      leadId: updated.leadId,
      stopReason: 'CUSTOMER_REPLIED',
      actorUserId: actorUserId || null,
      recalculateNextActionText: `Preparer le rendez-vous confirme ${updated.reference} du ${start.toISOString().slice(0, 16).replace('T', ' ')}`,
    });

    await this.identityService.appendTimelineEvent({
      identityId: updated.identityId,
      customerId: updated.customerId,
      leadId: updated.leadId,
      opportunityId: updated.opportunityId,
      eventCategory: 'APPOINTMENT',
      eventType: 'APPOINTMENT_CONFIRMED',
      title: `Rendez-vous ${updated.reference} confirme (${start.toISOString().slice(0, 16).replace('T', ' ')})`,
      description: updated.locationOrLink,
      actorUserId: actorUserId || null,
    });

    return updated;
  }

  async updateAppointmentLifecycle(
    appointmentId: string,
    input: {
      status: 'RESCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
      scheduledStartAt?: string;
      scheduledEndAt?: string;
      meetingNotes?: string;
      createFollowUpTitle?: string;
    },
    actorUserId: string,
  ) {
    const apt = await this.prisma.appointment.findUnique({ where: { id: appointmentId } });
    if (!apt) throw new NotFoundException('Appointment not found');

    const updated = await this.prisma.appointment.update({
      where: { id: apt.id },
      data: {
        status: input.status as AppointmentLifecycleStatus,
        ...(input.scheduledStartAt ? { scheduledStartAt: new Date(input.scheduledStartAt) } : {}),
        ...(input.scheduledEndAt ? { scheduledEndAt: new Date(input.scheduledEndAt) } : {}),
        ...(input.meetingNotes !== undefined ? { meetingNotes: input.meetingNotes } : {}),
      },
    });

    if (input.status === 'COMPLETED' && input.createFollowUpTitle) {
      await this.prisma.task.create({
        data: {
          title: input.createFollowUpTitle,
          description: input.meetingNotes || '',
          taskType: TaskType.FOLLOW_UP,
          priority: PriorityLevel.HIGH,
          assigneeId: apt.organizerId || actorUserId,
          dueAt: new Date(Date.now() + 24 * 3600 * 1000),
          customerId: apt.customerId,
          leadId: apt.leadId,
        },
      });
    }

    await this.identityService.appendTimelineEvent({
      identityId: apt.identityId,
      customerId: apt.customerId,
      leadId: apt.leadId,
      opportunityId: apt.opportunityId,
      eventCategory: 'APPOINTMENT',
      eventType: `APPOINTMENT_${input.status}`,
      title: `Rendez-vous ${apt.reference} -> ${input.status}`,
      description: input.meetingNotes || '',
      actorUserId,
    });

    return updated;
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweepAppointmentReminders() {
    const in24h = new Date(Date.now() + 24 * 3600 * 1000);
    const dueReminders = await this.prisma.appointment.findMany({
      where: {
        status: AppointmentLifecycleStatus.CONFIRMED,
        reminderSentAt: null,
        scheduledStartAt: { gte: new Date(), lte: in24h },
      },
      take: 25,
    });

    for (const apt of dueReminders) {
      await this.prisma.appointment.update({
        where: { id: apt.id },
        data: { reminderSentAt: new Date() },
      });
      if (apt.organizerId) {
        await this.prisma.notification.create({
          data: {
            userId: apt.organizerId,
            type: 'APPOINTMENT_REMINDER',
            title: `Rappel RDV sous 24h : ${apt.title}`,
            body: `Prevu le ${apt.scheduledStartAt?.toISOString().slice(0, 16).replace('T', ' ')}`,
            linkUrl: apt.customerId ? `/crm/customers/${apt.customerId}` : '/crm',
          },
        });
      }
    }
  }
}
