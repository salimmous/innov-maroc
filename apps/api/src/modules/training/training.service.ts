import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceState,
  CertificateStatus,
  DeliveryMode,
  Prisma,
  RegistrationStatus,
  SessionStatus,
  TrainerRoleType,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildPaginationMeta } from '../../common/dto/pagination.dto';

@Injectable()
export class TrainingService {
  constructor(private readonly prisma: PrismaService) {}

  async getCatalogueTaxonomy() {
    return this.prisma.trainingPole.findMany({
      orderBy: { sortOrder: 'asc' },
      include: {
        categories: {
          where: { isActive: true },
          orderBy: { name: 'asc' },
          include: {
            subcategories: { orderBy: { name: 'asc' } },
            _count: { select: { programmes: true } },
          },
        },
      },
    });
  }

  async listProgrammes(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    poleId?: string;
    categoryId?: string;
    subcategoryId?: string;
    isActive?: string;
  }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.TrainingProgrammeWhereInput = {
      deletedAt: null,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.subcategoryId ? { subcategoryId: query.subcategoryId } : {}),
      ...(query.poleId ? { category: { poleId: query.poleId } } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive === 'true' } : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { reference: { contains: q, mode: 'insensitive' } },
        { subcategoryLabel: { contains: q, mode: 'insensitive' } },
        { objectives: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.trainingProgramme.count({ where }),
      this.prisma.trainingProgramme.findMany({
        where,
        include: {
          category: { include: { pole: true } },
          subcategory: true,
          _count: { select: { sessions: true } },
        },
        orderBy: { reference: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async getProgramme(id: string) {
    const prog = await this.prisma.trainingProgramme.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: { include: { pole: true } },
        subcategory: true,
        programmeTrainers: { include: { trainer: true } },
        sessions: {
          where: { deletedAt: null },
          include: { location: true, trainer: true, _count: { select: { registrations: true } } },
          orderBy: { startDate: 'asc' },
        },
      },
    });
    if (!prog) throw new NotFoundException('Training programme not found');
    return prog;
  }

  async createProgramme(input: {
    reference: string;
    title: string;
    categoryId: string;
    subcategoryId?: string;
    subcategoryLabel?: string;
    description?: string;
    objectives?: string;
    prerequisites?: string;
    programmeDetails?: string;
    targetAudience?: string;
    durationDays?: number;
    durationHours?: number;
    priceInterMad?: number | null;
    priceIntraMad?: number | null;
    deliveryModes?: DeliveryMode[];
    requiredMaterials?: string;
  }) {
    const slug = `${input.reference}-${input.title}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 110);

    return this.prisma.trainingProgramme.create({
      data: {
        reference: input.reference.trim().toUpperCase(),
        slug,
        title: input.title.trim(),
        categoryId: input.categoryId,
        subcategoryId: input.subcategoryId || null,
        subcategoryLabel: input.subcategoryLabel || '',
        description: input.description || '',
        objectives: input.objectives || '',
        prerequisites: input.prerequisites || '',
        programmeDetails: input.programmeDetails || '',
        targetAudience: input.targetAudience || '',
        durationDays: input.durationDays || 3,
        durationHours: input.durationHours || (input.durationDays || 3) * 7,
        priceInterMad: input.priceInterMad ?? null,
        priceIntraMad: input.priceIntraMad ?? null,
        deliveryModesJson: input.deliveryModes || [
          DeliveryMode.IN_PERSON,
          DeliveryMode.ONLINE,
          DeliveryMode.IN_COMPANY,
          DeliveryMode.INTER_COMPANY,
        ],
        requiredMaterials: input.requiredMaterials || '',
      },
    });
  }

  async updateProgramme(id: string, data: Record<string, any>) {
    return this.prisma.trainingProgramme.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.objectives !== undefined ? { objectives: data.objectives } : {}),
        ...(data.prerequisites !== undefined ? { prerequisites: data.prerequisites } : {}),
        ...(data.programmeDetails !== undefined ? { programmeDetails: data.programmeDetails } : {}),
        ...(data.durationDays !== undefined ? { durationDays: Number(data.durationDays) } : {}),
        ...(data.priceInterMad !== undefined ? { priceInterMad: data.priceInterMad } : {}),
        ...(data.priceIntraMad !== undefined ? { priceIntraMad: data.priceIntraMad } : {}),
        ...(data.isActive !== undefined ? { isActive: Boolean(data.isActive) } : {}),
      },
    });
  }

  async listTrainers() {
    return this.prisma.trainer.findMany({
      where: { deletedAt: null },
      include: { _count: { select: { sessions: true, programmeTrainers: true } } },
      orderBy: { lastName: 'asc' },
    });
  }

  async createTrainer(input: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    roleType?: TrainerRoleType;
    specialties?: string[];
    bio?: string;
    dailyRateMad?: number;
    isInternal?: boolean;
  }) {
    return this.prisma.trainer.create({
      data: {
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone || null,
        roleType: input.roleType || TrainerRoleType.TRAINER,
        specialtiesJson: input.specialties || [],
        bio: input.bio || '',
        dailyRateMad: input.dailyRateMad ?? null,
        isInternal: Boolean(input.isInternal),
      },
    });
  }

  async listLocations() {
    return this.prisma.trainingLocation.findMany({
      where: { isActive: true },
      include: { rooms: { where: { isActive: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async listSessions(query: {
    page?: number;
    pageSize?: number;
    status?: SessionStatus;
    programmeId?: string;
    trainerId?: string;
  }) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const where: Prisma.TrainingSessionWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.programmeId ? { programmeId: query.programmeId } : {}),
      ...(query.trainerId ? { trainerId: query.trainerId } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.trainingSession.count({ where }),
      this.prisma.trainingSession.findMany({
        where,
        include: {
          programme: { select: { id: true, reference: true, title: true, durationDays: true } },
          trainer: { select: { id: true, firstName: true, lastName: true, email: true } },
          location: true,
          room: true,
          company: { select: { id: true, name: true } },
          _count: { select: { registrations: true } },
        },
        orderBy: { startDate: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createSession(input: {
    programmeId: string;
    deliveryMode?: DeliveryMode;
    startDate: string;
    endDate: string;
    scheduleText?: string;
    locationId?: string;
    roomId?: string;
    trainerId?: string;
    companyId?: string;
    capacity?: number;
    status?: SessionStatus;
    notes?: string;
  }) {
    const start = new Date(input.startDate);
    const end = new Date(input.endDate);
    if (end < start) {
      throw new BadRequestException('Session endDate cannot precede startDate');
    }

    if (input.trainerId) {
      const conflict = await this.prisma.trainingSession.findFirst({
        where: {
          deletedAt: null,
          trainerId: input.trainerId,
          status: { not: SessionStatus.CANCELLED },
          startDate: { lte: end },
          endDate: { gte: start },
        },
      });
      if (conflict) {
        throw new BadRequestException(
          `Trainer already assigned to overlapping session ${conflict.reference}`,
        );
      }
    }

    const count = await this.prisma.trainingSession.count();
    const reference = `SES-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

    return this.prisma.trainingSession.create({
      data: {
        reference,
        programmeId: input.programmeId,
        deliveryMode: input.deliveryMode || DeliveryMode.IN_PERSON,
        startDate: start,
        endDate: end,
        scheduleText: input.scheduleText || '09:00 - 17:00',
        locationId: input.locationId || null,
        roomId: input.roomId || null,
        trainerId: input.trainerId || null,
        companyId: input.companyId || null,
        capacity: input.capacity || 15,
        status: input.status || SessionStatus.OPEN,
        notes: input.notes || '',
      },
      include: { programme: true, trainer: true, location: true },
    });
  }

  async getSessionDetails(sessionId: string) {
    const session = await this.prisma.trainingSession.findFirst({
      where: { id: sessionId, deletedAt: null },
      include: {
        programme: { include: { category: { include: { pole: true } } } },
        trainer: true,
        location: true,
        room: true,
        company: true,
        registrations: {
          include: {
            participant: true,
            customer: true,
            attendance: { orderBy: { attendanceDate: 'asc' } },
            certificate: true,
            evaluation: true,
          },
          orderBy: { registeredAt: 'asc' },
        },
      },
    });
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  async registerParticipant(input: {
    sessionId: string;
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    jobTitle?: string;
    companyId?: string;
    customerId?: string;
    leadId?: string;
  }) {
    const session = await this.prisma.trainingSession.findFirst({
      where: { id: input.sessionId, deletedAt: null },
    });
    if (!session) throw new NotFoundException('Training session not found');

    const activeCount = await this.prisma.registration.count({
      where: {
        sessionId: session.id,
        status: { in: [RegistrationStatus.PENDING, RegistrationStatus.CONFIRMED] },
      },
    });

    const isWaitlisted = activeCount >= session.capacity;

    let participant = await this.prisma.participant.findFirst({
      where: { email: { equals: input.email.trim(), mode: 'insensitive' } },
    });
    if (!participant) {
      participant = await this.prisma.participant.create({
        data: {
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          email: input.email.trim().toLowerCase(),
          phone: input.phone || null,
          jobTitle: input.jobTitle || null,
          companyId: input.companyId || null,
        },
      });
    }

    const regCount = await this.prisma.registration.count();
    const reference = `REG-${new Date().getFullYear()}-${String(regCount + 1).padStart(4, '0')}-${Math.floor(10 + Math.random() * 89)}`;

    return this.prisma.registration.create({
      data: {
        reference,
        sessionId: session.id,
        participantId: participant.id,
        companyId: input.companyId || null,
        customerId: input.customerId || null,
        leadId: input.leadId || null,
        status: isWaitlisted ? RegistrationStatus.WAITLISTED : RegistrationStatus.CONFIRMED,
        confirmedAt: isWaitlisted ? null : new Date(),
      },
      include: { participant: true, session: { include: { programme: true } } },
    });
  }

  async recordAttendance(
    input: {
      registrationId: string;
      attendanceDate: string;
      morningState: AttendanceState;
      afternoonState: AttendanceState;
      hoursAttended?: number;
      remarks?: string;
    },
    recordedById: string,
  ) {
    const reg = await this.prisma.registration.findUnique({
      where: { id: input.registrationId },
    });
    if (!reg) throw new NotFoundException('Registration not found');
    const date = new Date(input.attendanceDate);

    return this.prisma.attendanceRecord.upsert({
      where: {
        registrationId_attendanceDate: {
          registrationId: reg.id,
          attendanceDate: date,
        },
      },
      update: {
        morningState: input.morningState,
        afternoonState: input.afternoonState,
        hoursAttended: input.hoursAttended ?? 7.0,
        remarks: input.remarks || '',
        recordedById,
      },
      create: {
        registrationId: reg.id,
        sessionId: reg.sessionId,
        attendanceDate: date,
        morningState: input.morningState,
        afternoonState: input.afternoonState,
        hoursAttended: input.hoursAttended ?? 7.0,
        remarks: input.remarks || '',
        recordedById,
      },
    });
  }

  async issueCertificate(registrationId: string) {
    const reg = await this.prisma.registration.findUnique({
      where: { id: registrationId },
      include: { participant: true, session: { include: { programme: true } }, attendance: true },
    });
    if (!reg) throw new NotFoundException('Registration not found');

    const existing = await this.prisma.certificate.findUnique({
      where: { registrationId },
    });
    if (existing) return existing;

    const certCount = await this.prisma.certificate.count();
    const certificateNumber = `CERT-${new Date().getFullYear()}-${String(certCount + 1).padStart(5, '0')}`;
    const verificationCode = `IM-${randomBytes(6).toString('hex').toUpperCase()}`;

    await this.prisma.registration.update({
      where: { id: registrationId },
      data: { status: RegistrationStatus.COMPLETED },
    });

    return this.prisma.certificate.create({
      data: {
        certificateNumber,
        registrationId: reg.id,
        participantId: reg.participantId,
        sessionId: reg.sessionId,
        status: CertificateStatus.ISSUED,
        verificationCode,
        issuedAt: new Date(),
      },
      include: { participant: true, session: { include: { programme: true } } },
    });
  }

  async submitEvaluation(input: {
    registrationId: string;
    overallRating: number;
    contentRating: number;
    trainerRating: number;
    organizationRating: number;
    comments?: string;
  }) {
    const reg = await this.prisma.registration.findUnique({ where: { id: input.registrationId } });
    if (!reg) throw new NotFoundException('Registration not found');

    return this.prisma.trainingEvaluation.upsert({
      where: { registrationId: reg.id },
      update: {
        overallRating: input.overallRating,
        contentRating: input.contentRating,
        trainerRating: input.trainerRating,
        organizationRating: input.organizationRating,
        comments: input.comments || '',
      },
      create: {
        registrationId: reg.id,
        sessionId: reg.sessionId,
        overallRating: input.overallRating,
        contentRating: input.contentRating,
        trainerRating: input.trainerRating,
        organizationRating: input.organizationRating,
        comments: input.comments || '',
      },
    });
  }

  async listRegistrations(query: { search?: string; status?: RegistrationStatus }) {
    const where: Prisma.RegistrationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { reference: { contains: q, mode: 'insensitive' } },
        { participant: { firstName: { contains: q, mode: 'insensitive' } } },
        { participant: { lastName: { contains: q, mode: 'insensitive' } } },
        { participant: { email: { contains: q, mode: 'insensitive' } } },
      ];
    }
    return this.prisma.registration.findMany({
      where,
      include: {
        participant: true,
        customer: { select: { id: true, displayName: true, customerCode: true } },
        session: {
          include: {
            programme: { select: { id: true, reference: true, title: true } },
          },
        },
        certificate: true,
        attendance: { orderBy: { attendanceDate: 'desc' } },
      },
      orderBy: { registeredAt: 'desc' },
      take: 100,
    });
  }

  async listAttendanceRecords() {
    return this.prisma.attendanceRecord.findMany({
      include: {
        registration: {
          include: {
            participant: true,
            session: {
              include: { programme: { select: { reference: true, title: true } } },
            },
          },
        },
      },
      orderBy: { attendanceDate: 'desc' },
      take: 100,
    });
  }

  async listCertificates() {
    return this.prisma.certificate.findMany({
      include: {
        participant: true,
        session: {
          include: { programme: { select: { reference: true, title: true } } },
        },
        registration: { select: { id: true, reference: true } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 100,
    });
  }

  async listEvaluations(sessionId?: string) {
    return this.prisma.trainingEvaluation.findMany({
      where: { ...(sessionId ? { sessionId } : {}) },
      include: {
        registration: { include: { participant: true, customer: { select: { displayName: true } } } },
        session: { include: { programme: { select: { reference: true, title: true } }, trainer: true } },
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    });
  }

  async listSessionMaterials(sessionId: string) {
    return this.prisma.document.findMany({
      where: { sessionId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTrainingProfitabilityAndFeedback() {
    const [sessions, evaluations] = await Promise.all([
      this.prisma.trainingSession.findMany({
        where: { deletedAt: null },
        include: {
          programme: {
            select: {
              id: true,
              reference: true,
              title: true,
              durationDays: true,
              priceInterMad: true,
            },
          },
          trainer: {
            select: { id: true, firstName: true, lastName: true, dailyRateMad: true },
          },
          company: { select: { id: true, name: true } },
          invoices: {
            where: { deletedAt: null, status: { notIn: ['CANCELLED', 'CREDITED'] } },
            select: { subtotalHt: true, totalTtc: true, paidAmountMad: true },
          },
          expenses: {
            where: { deletedAt: null, status: { not: 'CANCELLED' } },
            select: { amountHt: true, category: true },
          },
          registrations: { select: { id: true, status: true } },
          evaluations: {
            select: {
              overallRating: true,
              trainerRating: true,
              contentRating: true,
              organizationRating: true,
            },
          },
        },
        orderBy: { startDate: 'desc' },
        take: 100,
      }),
      this.prisma.trainingEvaluation.aggregate({
        _avg: {
          overallRating: true,
          contentRating: true,
          trainerRating: true,
          organizationRating: true,
        },
        _count: { _all: true },
      }),
    ]);

    const sessionRows = sessions.map((s) => {
      const invoicedHtMad = s.invoices.reduce((acc, inv) => acc + Number(inv.subtotalHt), 0);
      const fallbackUnitPrice = Number(s.programme.priceInterMad || 0);
      const confirmedRegs = s.registrations.filter(
        (r) => r.status === 'CONFIRMED' || r.status === 'COMPLETED',
      ).length;
      const recognizedRevenueHtMad =
        invoicedHtMad > 0 ? invoicedHtMad : confirmedRegs * fallbackUnitPrice;

      const recordedExpensesHtMad = s.expenses.reduce((acc, ex) => acc + Number(ex.amountHt), 0);
      const estimatedTrainerFeeMad =
        s.trainer?.dailyRateMad && recordedExpensesHtMad === 0
          ? Number(s.trainer.dailyRateMad) * (s.programme.durationDays || 1)
          : 0;
      const totalDirectCostHtMad = Number(
        (recordedExpensesHtMad + estimatedTrainerFeeMad).toFixed(2),
      );
      const grossMarginMad = Number((recognizedRevenueHtMad - totalDirectCostHtMad).toFixed(2));
      const marginPercent =
        recognizedRevenueHtMad > 0
          ? Number(((grossMarginMad / recognizedRevenueHtMad) * 100).toFixed(1))
          : 0;
      const avgRating =
        s.evaluations.length > 0
          ? Number(
              (
                s.evaluations.reduce((sum, ev) => sum + ev.overallRating, 0) / s.evaluations.length
              ).toFixed(2),
            )
          : null;

      return {
        sessionId: s.id,
        reference: s.reference,
        programmeTitle: s.programme.title,
        programmeReference: s.programme.reference,
        startDate: s.startDate,
        status: s.status,
        trainerName: s.trainer ? `${s.trainer.firstName} ${s.trainer.lastName}` : null,
        corporateClient: s.company?.name || null,
        participantsCount: confirmedRegs,
        recognizedRevenueHtMad,
        totalDirectCostHtMad,
        grossMarginMad,
        marginPercent,
        averageSatisfactionRating: avgRating,
      };
    });

    const totalRevenueHtMad = sessionRows.reduce((s, r) => s + r.recognizedRevenueHtMad, 0);
    const totalDirectCostHtMad = sessionRows.reduce((s, r) => s + r.totalDirectCostHtMad, 0);
    const totalGrossMarginMad = Number((totalRevenueHtMad - totalDirectCostHtMad).toFixed(2));

    return {
      summary: {
        sessionsAnalyzed: sessionRows.length,
        totalRevenueHtMad: Number(totalRevenueHtMad.toFixed(2)),
        totalDirectCostHtMad: Number(totalDirectCostHtMad.toFixed(2)),
        totalGrossMarginMad,
        overallMarginPercent:
          totalRevenueHtMad > 0
            ? Number(((totalGrossMarginMad / totalRevenueHtMad) * 100).toFixed(1))
            : 0,
        evaluationsCount: evaluations._count._all,
        averageOverallRating: evaluations._avg.overallRating
          ? Number(evaluations._avg.overallRating.toFixed(2))
          : null,
        averageTrainerRating: evaluations._avg.trainerRating
          ? Number(evaluations._avg.trainerRating.toFixed(2))
          : null,
      },
      sessions: sessionRows,
    };
  }
}
