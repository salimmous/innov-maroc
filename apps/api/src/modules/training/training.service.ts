import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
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
import { OutboxService } from '../jobs/jobs.module';

@Injectable()
export class TrainingService {
  private isSweepingUpcoming = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly outbox?: OutboxService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async sweepUpcomingSessions(): Promise<{ queued: number }> {
    if (this.isSweepingUpcoming || !this.outbox) return { queued: 0 };
    this.isSweepingUpcoming = true;
    try {
      const now = new Date();
      const in48h = new Date(now.getTime() + 48 * 3600 * 1000);
      const upcoming = await this.prisma.trainingSession.findMany({
        where: {
          deletedAt: null,
          status: { in: [SessionStatus.OPEN, SessionStatus.CONFIRMED] },
          startDate: { gte: now, lte: in48h },
        },
        include: { programme: { select: { title: true, reference: true } } },
        take: 50,
      });
      let queued = 0;
      for (const s of upcoming) {
        const dayKey = s.startDate.toISOString().slice(0, 10);
        await this.outbox.enqueue({
          aggregateType: 'TrainingSession',
          aggregateId: s.id,
          eventType: 'TRAINING_APPROACHING',
          idempotencyKey: `training-approaching:${s.id}:${dayKey}`,
          destination: 'NATIVE_AUTOMATION',
          payload: {
            sessionId: s.id,
            reference: s.reference,
            programmeTitle: s.programme?.title,
            startDate: s.startDate.toISOString(),
            locationId: s.locationId,
          },
        });
        queued++;
      }
      return { queued };
    } finally {
      this.isSweepingUpcoming = false;
    }
  }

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

    if (input.roomId) {
      const roomConflict = await this.prisma.trainingSession.findFirst({
        where: {
          deletedAt: null,
          roomId: input.roomId,
          status: { not: SessionStatus.CANCELLED },
          startDate: { lte: end },
          endDate: { gte: start },
        },
      });
      if (roomConflict) {
        throw new BadRequestException(
          `Classroom already booked for overlapping session ${roomConflict.reference}`,
        );
      }
    }

    const reference = await this.prisma.nextDocumentReference('SES', () =>
      this.prisma.trainingSession.count(),
    );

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
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "training_sessions" WHERE id = ${input.sessionId}::uuid FOR UPDATE`;
      const session = await tx.trainingSession.findFirst({
        where: { id: input.sessionId, deletedAt: null },
      });
      if (!session) throw new NotFoundException('Training session not found');
      if (
        session.status === SessionStatus.CANCELLED ||
        session.status === SessionStatus.COMPLETED
      ) {
        throw new BadRequestException(
          `Cannot register participant onto a ${session.status} session`,
        );
      }

      const normalizedEmail = input.email.trim().toLowerCase();
      let participant = await tx.participant.findFirst({
        where: { email: { equals: normalizedEmail, mode: 'insensitive' } },
      });
      if (!participant) {
        participant = await tx.participant.create({
          data: {
            firstName: input.firstName.trim(),
            lastName: input.lastName.trim(),
            email: normalizedEmail,
            phone: input.phone || null,
            jobTitle: input.jobTitle || null,
            companyId: input.companyId || null,
          },
        });
      }

      const duplicate = await tx.registration.findFirst({
        where: {
          sessionId: session.id,
          participantId: participant.id,
          status: { not: RegistrationStatus.CANCELLED },
        },
      });
      if (duplicate) {
        throw new BadRequestException('Participant is already registered in this session');
      }

      const activeCount = await tx.registration.count({
        where: {
          sessionId: session.id,
          status: { in: [RegistrationStatus.PENDING, RegistrationStatus.CONFIRMED] },
        },
      });

      const isWaitlisted = activeCount >= session.capacity;
      const reference = await this.prisma.nextDocumentReference(
        'REG',
        () => tx.registration.count(),
        tx,
      );

      const createdReg = await tx.registration.create({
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

      if (!isWaitlisted && this.outbox) {
        await this.outbox.enqueue(
          {
            aggregateType: 'Registration',
            aggregateId: createdReg.id,
            eventType: 'REGISTRATION_CONFIRMED',
            idempotencyKey: `registration-confirmed:${createdReg.id}`,
            destination: 'NATIVE_AUTOMATION',
            payload: {
              registrationId: createdReg.id,
              reference: createdReg.reference,
              sessionId: session.id,
              participantEmail: participant.email,
              customerId: input.customerId || null,
              leadId: input.leadId || null,
            },
          },
          tx,
        );
      }

      return createdReg;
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
    return this.prisma.$transaction(async (tx) => {
      const reg = await tx.registration.findUnique({
        where: { id: registrationId },
        include: { participant: true, session: { include: { programme: true } }, attendance: true },
      });
      if (!reg) throw new NotFoundException('Registration not found');
      if (
        reg.status !== RegistrationStatus.CONFIRMED &&
        reg.status !== RegistrationStatus.COMPLETED
      ) {
        throw new BadRequestException(
          `Cannot issue certificate for registration in status ${reg.status}`,
        );
      }
      const attended = reg.attendance.some(
        (a) =>
          a.morningState === AttendanceState.PRESENT ||
          a.morningState === AttendanceState.LATE ||
          a.afternoonState === AttendanceState.PRESENT ||
          a.afternoonState === AttendanceState.LATE,
      );
      if (!attended) {
        throw new BadRequestException(
          'Cannot issue training certificate without at least one verified PRESENT or LATE attendance record',
        );
      }

      const existing = await tx.certificate.findUnique({
        where: { registrationId },
      });
      if (existing) return existing;

      const certificateNumber = await this.prisma.nextDocumentReference(
        'CERT',
        () => tx.certificate.count(),
        tx,
      );
      const verificationCode = `IM-${randomBytes(6).toString('hex').toUpperCase()}`;

      await tx.registration.update({
        where: { id: registrationId },
        data: { status: RegistrationStatus.COMPLETED },
      });

      const cert = await tx.certificate.create({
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

      if (this.outbox) {
        await this.outbox.enqueue(
          {
            aggregateType: 'Certificate',
            aggregateId: cert.id,
            eventType: 'TRAINING_COMPLETED',
            idempotencyKey: `training-completed:${reg.id}`,
            destination: 'NATIVE_AUTOMATION',
            payload: {
              certificateId: cert.id,
              certificateNumber: cert.certificateNumber,
              registrationId: reg.id,
              sessionId: reg.sessionId,
              participantEmail: reg.participant.email,
              customerId: reg.customerId || null,
            },
          },
          tx,
        );
      }

      return cert;
    });
  }

  async renderCertificatePdf(
    certificateId: string,
  ): Promise<{ certificateNumber: string; pdfBuffer: Buffer }> {
    const cert = await this.prisma.certificate.findUnique({
      where: { id: certificateId },
      include: {
        participant: true,
        session: {
          include: {
            programme: true,
            location: true,
            trainer: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    if (!cert) throw new NotFoundException('Certificate not found');

    const clean = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[()\\]/g, '')
        .replace(/[^\x20-\x7E]/g, ' ');

    const lines: Array<{ font: 'F1' | 'F2'; size: number; yStep: number; text: string }> = [
      { font: 'F2', size: 16, yStep: 0, text: 'GROUPE INNOV MAROC - ATTESTATION DE FORMATION' },
      {
        font: 'F1',
        size: 9,
        yStep: -16,
        text: '39 Rue Vouziers, Angle Bd Emile Zola, Casablanca | RC 201549 | ICE 000217736000007',
      },
      {
        font: 'F2',
        size: 13,
        yStep: -28,
        text: `Certificat N° : ${cert.certificateNumber}   [Statut: ${cert.status}]`,
      },
      {
        font: 'F1',
        size: 11,
        yStep: -22,
        text: `Decerne a : ${cert.participant.firstName} ${cert.participant.lastName}`,
      },
      {
        font: 'F1',
        size: 10,
        yStep: -16,
        text: `Fonction / Entreprise : ${cert.participant.jobTitle || 'Participant professionnel'}`,
      },
      {
        font: 'F2',
        size: 11,
        yStep: -20,
        text: `Programme : ${cert.session.programme.reference} - ${cert.session.programme.title}`,
      },
      {
        font: 'F1',
        size: 10,
        yStep: -16,
        text: `Session : ${cert.session.reference} (${cert.session.startDate.toISOString().slice(0, 10)} au ${cert.session.endDate.toISOString().slice(0, 10)})`,
      },
      {
        font: 'F1',
        size: 10,
        yStep: -14,
        text: `Duree : ${cert.session.programme.durationDays} jours | Lieu : ${cert.session.location?.city || 'Casablanca / En ligne'}`,
      },
      {
        font: 'F2',
        size: 10,
        yStep: -24,
        text: `Code de verification authentique : ${cert.verificationCode}`,
      },
      {
        font: 'F1',
        size: 9,
        yStep: -14,
        text: `Emis le : ${(cert.issuedAt || cert.createdAt).toISOString().slice(0, 10)} | Verification publique disponible sur INNOV MAROC OS`,
      },
    ];

    const streamOps = ['BT', '45 780 Td'];
    for (const l of lines) {
      if (l.yStep !== 0) streamOps.push(`0 ${l.yStep} Td`);
      streamOps.push(`/${l.font} ${l.size} Tf`);
      streamOps.push(`(${clean(l.text).slice(0, 96)}) Tj`);
    }
    streamOps.push('ET');
    const contentStream = streamOps.join('\n');
    const objects = [
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj',
      `4 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}\nendstream endobj`,
      '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
      '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    ];
    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'utf8'));
      pdf += `${obj}\n`;
    }
    const xrefPos = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
    return { certificateNumber: cert.certificateNumber, pdfBuffer: Buffer.from(pdf, 'utf8') };
  }

  async verifyCertificateByCode(verificationCode: string) {
    const code = verificationCode.trim().toUpperCase();
    const cert = await this.prisma.certificate.findFirst({
      where: { verificationCode: code },
      include: {
        participant: { select: { firstName: true, lastName: true } },
        session: {
          select: {
            reference: true,
            startDate: true,
            endDate: true,
            programme: { select: { reference: true, title: true, durationDays: true } },
          },
        },
      },
    });
    if (!cert) throw new NotFoundException('Certificate verification code not found');

    return {
      valid: cert.status === CertificateStatus.ISSUED,
      certificateNumber: cert.certificateNumber,
      verificationCode: cert.verificationCode,
      status: cert.status,
      issuedAt: cert.issuedAt,
      holderName: `${cert.participant.firstName} ${cert.participant.lastName}`,
      programme: cert.session.programme,
      sessionReference: cert.session.reference,
      startDate: cert.session.startDate,
      endDate: cert.session.endDate,
    };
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
