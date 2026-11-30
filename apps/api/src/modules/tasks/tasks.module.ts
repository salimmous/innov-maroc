import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PriorityLevel, Prisma, TaskStatus, TaskType } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildPaginationMeta } from '../../common/dto/pagination.dto';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { CreateTaskDto, ListTasksQueryDto, UpdateTaskStatusDto } from './dto/tasks.dto';

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async sweepOverdueTasks(): Promise<void> {
    await this.prisma.task.updateMany({
      where: {
        deletedAt: null,
        status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
        dueAt: { lt: new Date() },
      },
      data: { status: TaskStatus.OVERDUE },
    });
  }

  async listTasks(
    query: {
      page?: number;
      pageSize?: number;
      status?: TaskStatus;
      assigneeId?: string;
      projectId?: string;
      taskType?: TaskType;
      priority?: PriorityLevel;
      search?: string;
    },
    user?: AuthenticatedUser,
  ) {
    const page = Math.max(1, Number(query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize || 25)));

    const isSupervisor =
      !user ||
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.roles.includes('ADMINISTRATOR') ||
      user.roles.includes('MANAGER') ||
      user.permissions.includes('team:read');

    const andClauses: Prisma.TaskWhereInput[] = [];
    if (!isSupervisor && user) {
      andClauses.push({ OR: [{ assigneeId: user.id }, { creatorId: user.id }] });
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      andClauses.push({
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { description: { contains: q, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.TaskWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}),
      ...(query.projectId ? { projectId: query.projectId } : {}),
      ...(query.taskType ? { taskType: query.taskType } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(andClauses.length > 0 ? { AND: andClauses } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.task.count({ where }),
      this.prisma.task.findMany({
        where,
        include: {
          assignee: { select: { id: true, firstName: true, lastName: true, email: true } },
          project: { select: { id: true, code: true, name: true, status: true } },
          lead: { select: { id: true, reference: true, fullName: true } },
          customer: { select: { id: true, customerCode: true, displayName: true } },
          trainingSession: { select: { id: true, reference: true, startDate: true } },
          invoice: { select: { id: true, reference: true, balanceDueMad: true } },
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async createTask(
    input: {
      title: string;
      description?: string;
      taskType?: TaskType;
      priority?: PriorityLevel;
      assigneeId?: string;
      dueAt?: string;
      recurrenceRule?: string;
      projectId?: string;
      leadId?: string;
      customerId?: string;
      contactId?: string;
      trainingSessionId?: string;
      invoiceId?: string;
    },
    creatorId: string,
  ) {
    if (!input.title?.trim()) {
      throw new BadRequestException('Task title is required');
    }
    const assigneeId = input.assigneeId || creatorId;
    const dueAt = input.dueAt ? new Date(input.dueAt) : new Date(Date.now() + 24 * 3600 * 1000);
    if (Number.isNaN(dueAt.getTime())) {
      throw new BadRequestException('Invalid dueAt timestamp');
    }

    const task = await this.prisma.task.create({
      data: {
        title: input.title.trim(),
        description: input.description || '',
        taskType: input.taskType || TaskType.FOLLOW_UP,
        priority: input.priority || PriorityLevel.MEDIUM,
        assigneeId,
        creatorId,
        dueAt,
        recurrenceRule: input.recurrenceRule || null,
        projectId: input.projectId || null,
        leadId: input.leadId || null,
        customerId: input.customerId || null,
        contactId: input.contactId || null,
        trainingSessionId: input.trainingSessionId || null,
        invoiceId: input.invoiceId || null,
      },
      include: {
        assignee: { select: { id: true, firstName: true, lastName: true } },
        project: { select: { id: true, code: true, name: true } },
      },
    });

    if (assigneeId) {
      await this.prisma.notification.create({
        data: {
          userId: assigneeId,
          type: 'TASK_ASSIGNED',
          title: `Nouvelle tache: ${task.title}`,
          body: `Echeance: ${task.dueAt?.toISOString().slice(0, 16).replace('T', ' ') || 'A planifier'}`,
          linkUrl: '/tasks',
          entityType: 'TASK',
          entityId: task.id,
        },
      });
    }

    return task;
  }

  async updateTaskStatus(taskId: string, status: TaskStatus, actor: AuthenticatedUser) {
    const existing = await this.prisma.task.findFirst({ where: { id: taskId, deletedAt: null } });
    if (!existing) throw new NotFoundException('Task not found');

    const isSupervisor =
      actor.roles.includes('SUPER_ADMIN') ||
      actor.roles.includes('COMPANY_OWNER') ||
      actor.roles.includes('MANAGER') ||
      actor.permissions.includes('team:write');
    if (
      !isSupervisor &&
      existing.assigneeId !== actor.id &&
      existing.creatorId !== actor.id
    ) {
      throw new ForbiddenException('You can only update tasks assigned to or created by you');
    }

    const completedAt = status === TaskStatus.COMPLETED ? new Date() : null;
    const updated = await this.prisma.task.update({
      where: { id: taskId },
      data: { status, completedAt },
    });

    if (status === TaskStatus.COMPLETED && existing.recurrenceRule && existing.dueAt) {
      const nextDue = new Date(existing.dueAt);
      if (existing.recurrenceRule === 'DAILY') nextDue.setDate(nextDue.getDate() + 1);
      else if (existing.recurrenceRule === 'WEEKLY') nextDue.setDate(nextDue.getDate() + 7);
      else if (existing.recurrenceRule === 'MONTHLY') nextDue.setMonth(nextDue.getMonth() + 1);

      await this.prisma.task.create({
        data: {
          title: existing.title,
          description: existing.description,
          taskType: existing.taskType,
          priority: existing.priority,
          assigneeId: existing.assigneeId,
          creatorId: actor.id,
          dueAt: nextDue,
          recurrenceRule: existing.recurrenceRule,
          projectId: existing.projectId,
          leadId: existing.leadId,
          customerId: existing.customerId,
          contactId: existing.contactId,
          trainingSessionId: existing.trainingSessionId,
          invoiceId: existing.invoiceId,
        },
      });
    }

    return updated;
  }

  async getUnifiedCalendar(from?: string, to?: string, user?: AuthenticatedUser) {
    const start = from ? new Date(from) : new Date(Date.now() - 14 * 24 * 3600 * 1000);
    const end = to ? new Date(to) : new Date(Date.now() + 60 * 24 * 3600 * 1000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('Invalid calendar date range');
    }

    const isSupervisor =
      !user ||
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.roles.includes('ADMINISTRATOR') ||
      user.roles.includes('MANAGER') ||
      user.permissions.includes('team:read');
    const canSeeAppointments =
      isSupervisor || Boolean(user?.permissions?.includes('crm:read'));

    const [tasks, sessions, appointments] = await Promise.all([
      this.prisma.task.findMany({
        where: {
          deletedAt: null,
          dueAt: { gte: start, lte: end },
          ...(!isSupervisor && user
            ? { OR: [{ assigneeId: user.id }, { creatorId: user.id }] }
            : {}),
        },
        include: { assignee: { select: { id: true, firstName: true, lastName: true } } },
        orderBy: { dueAt: 'asc' },
      }),
      this.prisma.trainingSession.findMany({
        where: {
          deletedAt: null,
          startDate: { lte: end },
          endDate: { gte: start },
        },
        include: { programme: { select: { reference: true, title: true } }, location: true },
        orderBy: { startDate: 'asc' },
      }),
      canSeeAppointments
        ? this.prisma.appointment.findMany({
            where: {
              scheduledStartAt: { gte: start, lte: end },
              status: { not: 'CANCELLED' },
            },
            include: { organizer: { select: { firstName: true, lastName: true } } },
            orderBy: { scheduledStartAt: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    return {
      range: { from: start.toISOString(), to: end.toISOString() },
      events: [
        ...tasks.map((t) => ({
          id: t.id,
          kind: 'TASK',
          title: t.title,
          start: t.dueAt,
          end: t.dueAt,
          status: t.status,
          priority: t.priority,
          owner: t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}` : null,
        })),
        ...sessions.map((s) => ({
          id: s.id,
          kind: 'TRAINING_SESSION',
          title: `${s.reference}: ${s.programme.title}`,
          start: s.startDate,
          end: s.endDate,
          status: s.status,
          location: s.location?.name || null,
        })),
        ...appointments.map((a) => ({
          id: a.id,
          kind: 'APPOINTMENT',
          title: `${a.reference}: ${a.title}`,
          start: a.scheduledStartAt,
          end: a.scheduledEndAt || a.scheduledStartAt,
          status: a.status,
          location: a.locationOrLink,
          owner: a.organizer ? `${a.organizer.firstName} ${a.organizer.lastName}` : null,
        })),
      ],
    };
  }
}

@ApiTags('Tasks, Projects & Unified Calendar')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  @RequirePermissions('tasks:read')
  list(@Query() query: ListTasksQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.listTasks(query, user);
  }

  @Get('calendar')
  @RequirePermissions('tasks:read')
  @ApiOperation({ summary: 'Unified calendar feed combining tasks, training sessions, and B2B appointments' })
  calendar(
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tasksService.getUnifiedCalendar(from, to, user);
  }

  @Post()
  @RequirePermissions('tasks:write')
  create(@Body() body: CreateTaskDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tasksService.createTask(body, user.id);
  }

  @Patch(':id/status')
  @RequirePermissions('tasks:write')
  updateStatus(
    @Param('id') id: string,
    @Body() body: UpdateTaskStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tasksService.updateTaskStatus(id, body.status, user);
  }
}

@Module({
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
