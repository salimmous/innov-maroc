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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import * as crypto from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import {
  EmployeeAttendanceState,
  InternalApprovalStatus,
  PriorityLevel,
  ProjectStatus,
  TaskStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import {
  CreateDepartmentDto,
  CreateEmployeeDto,
  CreateInternalApprovalDto,
  CreateProjectDto,
  DecideInternalApprovalDto,
  RecordEmployeeAttendanceDto,
  UpdateEmployeeDto,
  UpdateProjectDto,
  UpdateRolePermissionsDto,
} from './dto/team.dto';

@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  private async nextCode(prefix: string, countFn: () => Promise<number>): Promise<string> {
    return this.prisma.nextDocumentReference(prefix, countFn);
  }

  async listEmployees(departmentId?: string) {
    const employees = await this.prisma.employee.findMany({
      where: {
        deletedAt: null,
        ...(departmentId ? { departmentId } : {}),
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            isActive: true,
            lastLoginAt: true,
            userRoles: { include: { role: true } },
          },
        },
        department: true,
        primaryRole: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    if (employees.length === 0) return [];
    const userIds = employees.map((e) => e.userId);
    const empIds = employees.map((e) => e.id);
    const now = new Date();

    const [leadsGrp, openTasksGrp, overdueTasksGrp, wonDealsGrp, ticketsGrp, attendanceGrp] =
      await Promise.all([
        this.prisma.lead.groupBy({
          by: ['ownerId'],
          where: { ownerId: { in: userIds }, deletedAt: null },
          _count: { _all: true },
        }),
        this.prisma.task.groupBy({
          by: ['assigneeId'],
          where: {
            assigneeId: { in: userIds },
            deletedAt: null,
            status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS] },
          },
          _count: { _all: true },
        }),
        this.prisma.task.groupBy({
          by: ['assigneeId'],
          where: {
            assigneeId: { in: userIds },
            deletedAt: null,
            status: { in: [TaskStatus.TODO, TaskStatus.IN_PROGRESS, TaskStatus.OVERDUE] },
            dueAt: { lt: now },
          },
          _count: { _all: true },
        }),
        this.prisma.deal.groupBy({
          by: ['ownerId'],
          where: { ownerId: { in: userIds }, status: 'WON', deletedAt: null },
          _count: { _all: true },
        }),
        this.prisma.supportTicket.groupBy({
          by: ['assignedEmployeeId'],
          where: {
            assignedEmployeeId: { in: userIds },
            status: { in: ['RESOLVED', 'CLOSED'] },
          },
          _count: { _all: true },
        }),
        this.prisma.employeeAttendance.groupBy({
          by: ['employeeId'],
          where: {
            employeeId: { in: empIds },
            status: {
              in: [
                EmployeeAttendanceState.PRESENT,
                EmployeeAttendanceState.REMOTE,
                EmployeeAttendanceState.MISSION,
              ],
            },
          },
          _count: { _all: true },
        }),
      ]);

    const toMap = <T extends Record<string, any>>(rows: T[], key: keyof T) =>
      new Map(rows.filter((r) => r[key]).map((r) => [String(r[key]), Number(r._count?._all ?? 0)]));

    const leadsMap = toMap(leadsGrp, 'ownerId');
    const openMap = toMap(openTasksGrp, 'assigneeId');
    const overdueMap = toMap(overdueTasksGrp, 'assigneeId');
    const dealsMap = toMap(wonDealsGrp, 'ownerId');
    const ticketsMap = toMap(ticketsGrp, 'assignedEmployeeId');
    const attMap = toMap(attendanceGrp, 'employeeId');

    return employees.map((emp) => {
      const assignedLeads = leadsMap.get(emp.userId) ?? 0;
      const openTasks = openMap.get(emp.userId) ?? 0;
      const overdueTasks = overdueMap.get(emp.userId) ?? 0;
      const wonDeals = dealsMap.get(emp.userId) ?? 0;
      const resolvedTickets = ticketsMap.get(emp.userId) ?? 0;
      const attendanceDays = attMap.get(emp.id) ?? 0;
      const capacity = Math.max(1, emp.workloadCapacity || 40);
      const utilizationPercent = Math.min(100, Math.round((openTasks / capacity) * 100));
      return {
        ...emp,
        metrics: {
          assignedLeads,
          openTasks,
          overdueTasks,
          wonDeals,
          resolvedTickets,
          attendanceDays,
          utilizationPercent,
        },
      };
    });
  }

  async createEmployee(input: {
    email: string;
    password?: string;
    firstName: string;
    lastName: string;
    phone?: string;
    employeeCode?: string;
    jobPosition: string;
    departmentId?: string;
    roleCode: string;
    workloadCapacity?: number;
  }, actor?: AuthenticatedUser) {
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new BadRequestException('A user with this email already exists');
    }

    const role = await this.prisma.role.findUnique({ where: { code: input.roleCode } });
    if (!role) {
      throw new BadRequestException(`Unknown role code: ${input.roleCode}`);
    }
    const isSuperAdmin = Boolean(actor?.roles?.includes('SUPER_ADMIN'));
    if (
      actor &&
      (role.code === 'SUPER_ADMIN' || role.code === 'COMPANY_OWNER') &&
      !isSuperAdmin
    ) {
      throw new ForbiddenException(
        'Only SUPER_ADMIN may provision SUPER_ADMIN or COMPANY_OWNER accounts',
      );
    }

    const rawPassword = input.password || crypto.randomBytes(16).toString('base64url');
    const passwordHash = await bcrypt.hash(rawPassword, 12);
    const empCount = await this.prisma.employee.count();
    const employeeCode =
      input.employeeCode || `IM-EMP-${String(empCount + 1).padStart(3, '0')}`;

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          phone: input.phone || null,
          isActive: true,
        },
      });

      await tx.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });

      const employee = await tx.employee.create({
        data: {
          userId: user.id,
          departmentId: input.departmentId || null,
          primaryRoleId: role.id,
          employeeCode,
          jobPosition: input.jobPosition.trim(),
          phone: input.phone || null,
          workloadCapacity: input.workloadCapacity ?? 40,
        },
        include: {
          user: { select: { id: true, email: true, firstName: true, lastName: true } },
          department: true,
          primaryRole: true,
        },
      });

      return employee;
    });
  }

  async updateEmployeeRoleAndStatus(
    employeeId: string,
    body: {
      roleCode?: string;
      isActive?: boolean;
      departmentId?: string;
      jobPosition?: string;
      workloadCapacity?: number;
    },
    actor?: AuthenticatedUser,
  ) {
    const emp = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      include: {
        primaryRole: true,
        user: { include: { userRoles: { include: { role: true } } } },
      },
    });
    if (!emp) throw new NotFoundException('Employee not found');

    const isSuperAdmin = Boolean(actor?.roles?.includes('SUPER_ADMIN'));
    const targetIsProtected =
      emp.primaryRole?.code === 'SUPER_ADMIN' ||
      emp.primaryRole?.code === 'COMPANY_OWNER' ||
      emp.user.userRoles.some(
        (ur) => ur.role.code === 'SUPER_ADMIN' || ur.role.code === 'COMPANY_OWNER',
      );
    if (
      actor &&
      (targetIsProtected ||
        body.roleCode === 'SUPER_ADMIN' ||
        body.roleCode === 'COMPANY_OWNER') &&
      !isSuperAdmin
    ) {
      throw new ForbiddenException(
        'Only SUPER_ADMIN may modify or assign SUPER_ADMIN / COMPANY_OWNER roles',
      );
    }

    if (body.isActive !== undefined || body.roleCode !== undefined) {
      await this.prisma.user.update({
        where: { id: emp.userId },
        data: {
          ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
          tokenVersion: { increment: 1 },
        },
      });
    }

    let primaryRoleId = emp.primaryRoleId;
    if (body.roleCode) {
      const role = await this.prisma.role.findUnique({ where: { code: body.roleCode } });
      if (!role) throw new BadRequestException('Role not found');
      primaryRoleId = role.id;
      await this.prisma.userRole.deleteMany({ where: { userId: emp.userId } });
      await this.prisma.userRole.create({ data: { userId: emp.userId, roleId: role.id } });
    }

    return this.prisma.employee.update({
      where: { id: employeeId },
      data: {
        primaryRoleId,
        ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
        ...(body.jobPosition !== undefined ? { jobPosition: body.jobPosition } : {}),
        ...(body.workloadCapacity !== undefined
          ? { workloadCapacity: Number(body.workloadCapacity) }
          : {}),
      },
      include: { department: true, primaryRole: true },
    });
  }

  async listDepartments() {
    return this.prisma.department.findMany({
      include: { _count: { select: { employees: true, projects: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createDepartment(input: {
    code: string;
    name: string;
    description?: string;
    managerName?: string;
  }) {
    if (!input.code?.trim() || !input.name?.trim()) {
      throw new BadRequestException('Department code and name are required');
    }
    return this.prisma.department.upsert({
      where: { code: input.code.trim().toUpperCase() },
      update: {
        name: input.name.trim(),
        description: input.description || '',
        managerName: input.managerName || null,
      },
      create: {
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description || '',
        managerName: input.managerName || null,
      },
    });
  }

  async listRolesAndPermissions() {
    const [roles, permissions] = await Promise.all([
      this.prisma.role.findMany({
        include: {
          rolePermissions: { include: { permission: true } },
          _count: { select: { userRoles: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { action: 'asc' }] }),
    ]);
    return { roles, permissions };
  }

  async updateRolePermissions(
    roleId: string,
    permissionCodes: string[],
    actor?: AuthenticatedUser,
  ) {
    const targetRole = await this.prisma.role.findUnique({ where: { id: roleId } });
    if (!targetRole) throw new NotFoundException('Role not found');

    const isSuperAdmin = Boolean(actor?.roles?.includes('SUPER_ADMIN'));
    if (actor && !isSuperAdmin) {
      if (targetRole.code === 'SUPER_ADMIN' || targetRole.code === 'COMPANY_OWNER') {
        throw new ForbiddenException('Only SUPER_ADMIN may modify executive role permissions');
      }
      const unauthorized = permissionCodes.filter((code) => !actor.permissions.includes(code));
      if (unauthorized.length > 0) {
        throw new ForbiddenException(
          `Cannot grant permissions you do not hold: ${unauthorized.join(', ')}`,
        );
      }
    }

    const perms = await this.prisma.permission.findMany({
      where: { code: { in: permissionCodes } },
    });
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId } }),
      this.prisma.rolePermission.createMany({
        data: perms.map((p) => ({ roleId, permissionId: p.id })),
      }),
    ]);
    return this.prisma.role.findUnique({
      where: { id: roleId },
      include: { rolePermissions: { include: { permission: true } } },
    });
  }

  // --- HR: Projects, Employee Attendance & Internal Approvals ---

  async listProjects(query: { departmentId?: string; status?: ProjectStatus }) {
    return this.prisma.project.findMany({
      where: {
        ...(query.departmentId ? { departmentId: query.departmentId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      include: {
        department: true,
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
        customer: { select: { id: true, customerCode: true, displayName: true } },
        _count: { select: { tasks: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createProject(
    input: {
      name: string;
      description?: string;
      departmentId?: string;
      ownerId?: string;
      customerId?: string;
      priority?: PriorityLevel;
      dueDate?: string;
      budgetMad?: number;
    },
    actorUserId: string,
  ) {
    if (!input.name?.trim()) {
      throw new BadRequestException('Project name is required');
    }
    const code = await this.nextCode('PRJ', () => this.prisma.project.count());
    return this.prisma.project.create({
      data: {
        code,
        name: input.name.trim(),
        description: input.description || '',
        departmentId: input.departmentId || null,
        ownerId: input.ownerId || actorUserId,
        customerId: input.customerId || null,
        priority: input.priority || PriorityLevel.MEDIUM,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        budgetMad: input.budgetMad ?? 0,
      },
      include: {
        department: true,
        owner: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async updateProject(
    projectId: string,
    input: {
      status?: ProjectStatus;
      progressPercent?: number;
      ownerId?: string;
      dueDate?: string;
    },
  ) {
    const existing = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!existing) throw new NotFoundException('Project not found');
    return this.prisma.project.update({
      where: { id: projectId },
      data: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.progressPercent !== undefined
          ? { progressPercent: Math.max(0, Math.min(100, Number(input.progressPercent))) }
          : {}),
        ...(input.ownerId ? { ownerId: input.ownerId } : {}),
        ...(input.dueDate ? { dueDate: new Date(input.dueDate) } : {}),
      },
      include: { department: true, owner: { select: { id: true, firstName: true, lastName: true } } },
    });
  }

  async listEmployeeAttendance(employeeId?: string) {
    return this.prisma.employeeAttendance.findMany({
      where: { ...(employeeId ? { employeeId } : {}) },
      include: {
        employee: {
          include: {
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
            department: true,
          },
        },
      },
      orderBy: { workDate: 'desc' },
      take: 100,
    });
  }

  async recordEmployeeAttendance(
    input: {
      employeeId: string;
      workDate: string;
      status?: EmployeeAttendanceState;
      hoursWorked?: number;
      notes?: string;
    },
    actorUserId: string,
  ) {
    const emp = await this.prisma.employee.findUnique({ where: { id: input.employeeId } });
    if (!emp) throw new NotFoundException('Employee not found');

    const dateObj = new Date(`${input.workDate.slice(0, 10)}T00:00:00.000Z`);
    const status = input.status || EmployeeAttendanceState.PRESENT;
    const defaultHours =
      status === EmployeeAttendanceState.ABSENT || status === EmployeeAttendanceState.LEAVE
        ? 0
        : 8.0;

    return this.prisma.employeeAttendance.upsert({
      where: {
        employeeId_workDate: {
          employeeId: emp.id,
          workDate: dateObj,
        },
      },
      update: {
        status,
        hoursWorked: input.hoursWorked ?? defaultHours,
        notes: input.notes || '',
        recordedById: actorUserId,
      },
      create: {
        employeeId: emp.id,
        workDate: dateObj,
        status,
        checkInAt: status === EmployeeAttendanceState.PRESENT ? new Date() : null,
        hoursWorked: input.hoursWorked ?? defaultHours,
        notes: input.notes || '',
        recordedById: actorUserId,
      },
      include: {
        employee: {
          include: { user: { select: { firstName: true, lastName: true } }, department: true },
        },
      },
    });
  }

  async listInternalApprovals(status?: InternalApprovalStatus) {
    return this.prisma.internalApprovalRequest.findMany({
      where: { ...(status ? { status } : {}) },
      include: {
        requester: { select: { id: true, firstName: true, lastName: true, email: true } },
        approver: { select: { id: true, firstName: true, lastName: true, email: true } },
        department: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createInternalApproval(
    input: {
      category: string;
      title: string;
      description?: string;
      amountMad?: number;
      departmentId?: string;
    },
    requesterId: string,
  ) {
    if (!input.title?.trim()) {
      throw new BadRequestException('Approval title is required');
    }
    const reference = await this.nextCode('APR', () =>
      this.prisma.internalApprovalRequest.count(),
    );
    return this.prisma.internalApprovalRequest.create({
      data: {
        reference,
        requesterId,
        departmentId: input.departmentId || null,
        category: input.category || 'EXPENSE',
        title: input.title.trim(),
        description: input.description || '',
        amountMad: input.amountMad ?? null,
        status: InternalApprovalStatus.PENDING,
      },
      include: {
        requester: { select: { id: true, firstName: true, lastName: true } },
        department: true,
      },
    });
  }

  async decideInternalApproval(
    approvalId: string,
    body: { status: 'APPROVED' | 'REJECTED'; decisionNotes?: string },
    approverId: string,
  ) {
    const reqItem = await this.prisma.internalApprovalRequest.findUnique({
      where: { id: approvalId },
    });
    if (!reqItem) throw new NotFoundException('Approval request not found');
    if (reqItem.requesterId === approverId) {
      throw new ForbiddenException('Self-approval is not permitted (separation of duties)');
    }
    if (reqItem.status !== InternalApprovalStatus.PENDING) {
      throw new BadRequestException('Only PENDING approval requests can be decided');
    }

    const updated = await this.prisma.internalApprovalRequest.update({
      where: { id: approvalId },
      data: {
        status: body.status === 'APPROVED' ? InternalApprovalStatus.APPROVED : InternalApprovalStatus.REJECTED,
        approverId,
        decidedAt: new Date(),
        decisionNotes: body.decisionNotes || '',
      },
      include: {
        requester: { select: { id: true, firstName: true, lastName: true } },
        approver: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    await this.prisma.notification.create({
      data: {
        userId: reqItem.requesterId,
        type: 'INTERNAL_APPROVAL_DECIDED',
        title: `Demande ${reqItem.reference} : ${updated.status}`,
        body: body.decisionNotes || reqItem.title,
        linkUrl: '/team',
        entityType: 'INTERNAL_APPROVAL',
        entityId: updated.id,
      },
    });

    return updated;
  }

  async getPerformanceAndWorkloadOverview() {
    const [employees, departments, activeProjectsCount, pendingApprovalsCount] = await Promise.all([
      this.listEmployees(),
      this.listDepartments(),
      this.prisma.project.count({ where: { status: ProjectStatus.ACTIVE } }),
      this.prisma.internalApprovalRequest.count({ where: { status: InternalApprovalStatus.PENDING } }),
    ]);

    const departmentBreakdown = departments.map((dept) => {
      const staff = employees.filter((e) => e.departmentId === dept.id);
      const openTasks = staff.reduce((s, e) => s + e.metrics.openTasks, 0);
      const overdueTasks = staff.reduce((s, e) => s + e.metrics.overdueTasks, 0);
      const wonDeals = staff.reduce((s, e) => s + e.metrics.wonDeals, 0);
      return {
        departmentId: dept.id,
        code: dept.code,
        name: dept.name,
        headcount: staff.length,
        openTasks,
        overdueTasks,
        wonDeals,
      };
    });

    return {
      activeProjectsCount,
      pendingApprovalsCount,
      totalEmployees: employees.length,
      overloadedEmployeesCount: employees.filter((e) => e.metrics.utilizationPercent >= 85).length,
      departmentBreakdown,
      employees,
    };
  }

  async listNotifications(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markNotificationRead(userId: string, notificationId: string) {
    return this.prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllNotificationsRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
  }
}

@ApiTags('Team, HR, Projects, Attendance & RBAC')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('team')
export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  @Get('employees')
  @RequirePermissions('team:read')
  listEmployees(@Query('departmentId') departmentId?: string) {
    return this.teamService.listEmployees(departmentId);
  }

  @Post('employees')
  @RequirePermissions('team:write')
  @ApiOperation({ summary: 'Provision employee profile, user account, and RBAC role' })
  createEmployee(
    @Body() body: CreateEmployeeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.teamService.createEmployee(body, user);
  }

  @Patch('employees/:id')
  @RequirePermissions('team:write')
  updateEmployee(
    @Param('id') id: string,
    @Body() body: UpdateEmployeeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.teamService.updateEmployeeRoleAndStatus(id, body, user);
  }

  @Get('departments')
  @RequirePermissions('team:read')
  listDepartments() {
    return this.teamService.listDepartments();
  }

  @Post('departments')
  @RequirePermissions('team:write')
  createDepartment(@Body() body: CreateDepartmentDto) {
    return this.teamService.createDepartment(body);
  }

  @Get('roles')
  @RequirePermissions('team:read')
  listRoles() {
    return this.teamService.listRolesAndPermissions();
  }

  @Put('roles/:id/permissions')
  @RequirePermissions('team:write')
  updateRolePermissions(
    @Param('id') id: string,
    @Body() body: UpdateRolePermissionsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.teamService.updateRolePermissions(id, body.permissionCodes || [], user);
  }

  @Get('performance')
  @RequirePermissions('team:read')
  performance() {
    return this.teamService.getPerformanceAndWorkloadOverview();
  }

  @Get('projects')
  @RequirePermissions('team:read')
  listProjects(
    @Query('departmentId') departmentId?: string,
    @Query('status') status?: ProjectStatus,
  ) {
    return this.teamService.listProjects({ departmentId, status });
  }

  @Post('projects')
  @RequirePermissions('hr:write')
  createProject(@Body() body: CreateProjectDto, @CurrentUser() user: AuthenticatedUser) {
    return this.teamService.createProject(body as any, user.id);
  }

  @Patch('projects/:id')
  @RequirePermissions('hr:write')
  updateProject(@Param('id') id: string, @Body() body: UpdateProjectDto) {
    return this.teamService.updateProject(id, body);
  }

  @Get('attendance')
  @RequirePermissions('hr:read')
  listAttendance(@Query('employeeId') employeeId?: string) {
    return this.teamService.listEmployeeAttendance(employeeId);
  }

  @Post('attendance')
  @RequirePermissions('hr:write')
  recordAttendance(@Body() body: RecordEmployeeAttendanceDto, @CurrentUser() user: AuthenticatedUser) {
    return this.teamService.recordEmployeeAttendance(body as any, user.id);
  }

  @Get('approvals')
  @RequirePermissions('team:read')
  listApprovals(@Query('status') status?: InternalApprovalStatus) {
    return this.teamService.listInternalApprovals(status);
  }

  @Post('approvals')
  @RequirePermissions('tasks:write')
  createApproval(@Body() body: CreateInternalApprovalDto, @CurrentUser() user: AuthenticatedUser) {
    return this.teamService.createInternalApproval(
      { ...body, category: body.category || 'GENERAL' },
      user.id,
    );
  }

  @Post('approvals/:id/decide')
  @RequirePermissions('hr:write')
  decideApproval(
    @Param('id') id: string,
    @Body() body: DecideInternalApprovalDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.teamService.decideInternalApproval(id, body, user.id);
  }

  @Get('notifications')
  listNotifications(@CurrentUser() user: AuthenticatedUser) {
    return this.teamService.listNotifications(user.id);
  }

  @Post('notifications/:id/read')
  markRead(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.teamService.markNotificationRead(user.id, id);
  }

  @Post('notifications/read-all')
  markAllRead(@CurrentUser() user: AuthenticatedUser) {
    return this.teamService.markAllNotificationsRead(user.id);
  }
}

@Module({
  controllers: [TeamController],
  providers: [TeamService],
  exports: [TeamService],
})
export class TeamModule {}
