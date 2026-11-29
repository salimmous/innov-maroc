import {
  BadRequestException,
  Body,
  Controller,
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
import {
  AutomationTriggerType,
  PriorityLevel,
  SupportTicketStatus,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import { AiModule, AiOrchestratorService } from '../ai/ai.module';
import { AutomationsModule, AutomationsService } from '../automations/automations.module';
import { LifecycleModule, IdentityService } from '../lifecycle/lifecycle.module';

@Injectable()
export class SupportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiOrchestratorService,
    private readonly automations: AutomationsService,
    private readonly identityService: IdentityService,
  ) {}

  private async nextTicketRef(): Promise<string> {
    const year = new Date().getFullYear();
    const count = await this.prisma.supportTicket.count();
    const rand = Math.floor(100 + Math.random() * 900);
    return `TKT-${year}-${String(count + 1).padStart(4, '0')}-${rand}`;
  }

  private computeSlaHours(priority: PriorityLevel, category: string): number {
    if (priority === PriorityLevel.CRITICAL || category === 'COMPLAINT') return 2;
    if (priority === PriorityLevel.HIGH) return 8;
    if (priority === PriorityLevel.MEDIUM) return 24;
    return 48;
  }

  async listTickets(query: {
    status?: SupportTicketStatus;
    priority?: PriorityLevel;
    customerId?: string;
    assignedEmployeeId?: string;
  }) {
    return this.prisma.supportTicket.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.priority ? { priority: query.priority } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.assignedEmployeeId ? { assignedEmployeeId: query.assignedEmployeeId } : {}),
      },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true } },
        identity: { select: { id: true, reference: true, displayName: true } },
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, email: true } },
        _count: { select: { messages: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
  }

  async getTicketById(ticketId: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true, billingEmail: true } },
        identity: { select: { id: true, reference: true, displayName: true } },
        assignedEmployee: { select: { id: true, firstName: true, lastName: true, email: true } },
        messages: {
          include: {
            authorUser: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ticket) throw new NotFoundException('Support ticket not found');
    return ticket;
  }

  async createTicket(
    input: {
      customerId?: string;
      email?: string;
      subject: string;
      description: string;
      category?: string;
      priority?: PriorityLevel;
      sourceChannel?: string;
      sessionId?: string;
      assignedEmployeeId?: string;
    },
    actorUserId?: string,
  ) {
    if (!input.subject?.trim() || !input.description?.trim()) {
      throw new BadRequestException('Ticket subject and description are required');
    }

    let resolvedCustomerId = input.customerId || null;
    let resolvedIdentityId: string | null = null;
    let resolvedContactId: string | null = null;
    let resolvedCompanyId: string | null = null;

    if (resolvedCustomerId) {
      const cust = await this.prisma.customer.findUnique({
        where: { id: resolvedCustomerId },
        include: { identity: true },
      });
      if (cust) {
        resolvedIdentityId = cust.identity?.id || null;
        resolvedContactId = cust.contactId;
        resolvedCompanyId = cust.companyId;
      }
    } else if (input.email) {
      const resolved = await this.identityService.resolveOrCreateIdentity({
        email: input.email,
        channel: input.sourceChannel || 'SUPPORT',
        isMarketingOnly: false,
      });
      resolvedIdentityId = resolved.identity.id;
      resolvedCustomerId = resolved.customerId;
      resolvedContactId = resolved.contact?.id || null;
      resolvedCompanyId = resolved.company?.id || null;
    }

    let aiOut: Record<string, any> = {};
    try {
      const aiExec = await this.ai.executeAgent(
        'support-agent',
        {
          customerId: resolvedCustomerId,
          subject: input.subject,
          text: `${input.subject}\n${input.description}`,
        },
        actorUserId,
      );
      aiOut = (aiExec.outputStructuredJson as Record<string, any>) || {};
    } catch {
      aiOut = {};
    }

    const category = input.category || aiOut.detectedCategory || 'GENERAL';
    const priority: PriorityLevel =
      input.priority ||
      (aiOut.recommendedPriority === 'CRITICAL'
        ? PriorityLevel.CRITICAL
        : aiOut.recommendedPriority === 'HIGH'
          ? PriorityLevel.HIGH
          : PriorityLevel.MEDIUM);

    const assigneeId =
      input.assignedEmployeeId ||
      actorUserId ||
      (await this.prisma.user.findFirst({ where: { isActive: true, deletedAt: null } }))?.id ||
      null;

    const reference = await this.nextTicketRef();
    const slaHours = this.computeSlaHours(priority, category);

    const ticket = await this.prisma.supportTicket.create({
      data: {
        reference,
        customerId: resolvedCustomerId,
        identityId: resolvedIdentityId,
        contactId: resolvedContactId,
        companyId: resolvedCompanyId,
        sessionId: input.sessionId || null,
        subject: input.subject.trim(),
        description: input.description.trim(),
        category,
        priority,
        status: SupportTicketStatus.OPEN,
        sourceChannel: input.sourceChannel || 'INTERNAL',
        assignedEmployeeId: assigneeId,
        aiSummary: aiOut.summary || input.subject.trim(),
        aiSuggestedReply: aiOut.suggestedReply || null,
        slaDueAt: new Date(Date.now() + slaHours * 3600 * 1000),
        messages: {
          create: {
            authorUserId: input.sourceChannel === 'PORTAL' ? null : actorUserId || null,
            portalContactEmail: input.email || null,
            senderType: input.sourceChannel === 'PORTAL' ? 'CUSTOMER' : 'EMPLOYEE',
            content: input.description.trim(),
            isInternal: false,
          },
        },
      },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true } },
        assignedEmployee: { select: { id: true, firstName: true, lastName: true } },
        messages: true,
      },
    });

    if (resolvedIdentityId || resolvedCustomerId) {
      await this.identityService.appendTimelineEvent({
        identityId: resolvedIdentityId,
        customerId: resolvedCustomerId,
        eventCategory: 'SUPPORT',
        eventType: 'SUPPORT_TICKET_OPENED',
        title: `Ticket Support ${ticket.reference} ouvert : ${ticket.subject}`,
        description: `Categorie: ${category} | Priorite: ${priority} | SLA: ${slaHours}h`,
        actorUserId: actorUserId || null,
      });
    }

    await this.automations.triggerEvent(
      AutomationTriggerType.SUPPORT_TICKET_CREATED,
      ticket.id,
      {
        ticketId: ticket.id,
        reference: ticket.reference,
        customerId: resolvedCustomerId,
        ownerId: assigneeId,
        subject: ticket.subject,
        priority,
      },
    );

    return ticket;
  }

  async addTicketMessage(
    ticketId: string,
    input: { content: string; isInternal?: boolean },
    user: AuthenticatedUser,
  ) {
    if (!input.content?.trim()) {
      throw new BadRequestException('Message content is required');
    }
    const ticket = await this.prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new NotFoundException('Support ticket not found');

    const isInternal = Boolean(input.isInternal);
    const msg = await this.prisma.supportTicketMessage.create({
      data: {
        ticketId: ticket.id,
        authorUserId: user.id,
        senderType: 'EMPLOYEE',
        content: input.content.trim(),
        isInternal,
      },
      include: {
        authorUser: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    await this.prisma.supportTicket.update({
      where: { id: ticket.id },
      data: {
        ...(!isInternal && !ticket.firstRespondedAt ? { firstRespondedAt: new Date() } : {}),
        status: !isInternal
          ? SupportTicketStatus.WAITING_CUSTOMER
          : ticket.status === SupportTicketStatus.OPEN
            ? SupportTicketStatus.IN_PROGRESS
            : ticket.status,
      },
    });

    return msg;
  }

  async updateTicket(
    ticketId: string,
    input: {
      status?: SupportTicketStatus;
      priority?: PriorityLevel;
      assignedEmployeeId?: string;
      satisfactionRating?: number;
      satisfactionComment?: string;
    },
    actorUserId: string,
  ) {
    const existing = await this.prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!existing) throw new NotFoundException('Support ticket not found');

    const isResolving =
      input.status &&
      (input.status === SupportTicketStatus.RESOLVED || input.status === SupportTicketStatus.CLOSED) &&
      !existing.resolvedAt;

    const updated = await this.prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
        ...(input.assignedEmployeeId !== undefined
          ? { assignedEmployeeId: input.assignedEmployeeId }
          : {}),
        ...(input.satisfactionRating !== undefined
          ? { satisfactionRating: Number(input.satisfactionRating) }
          : {}),
        ...(input.satisfactionComment !== undefined
          ? { satisfactionComment: input.satisfactionComment }
          : {}),
        ...(isResolving ? { resolvedAt: new Date() } : {}),
      },
    });

    if (isResolving && (existing.identityId || existing.customerId)) {
      await this.identityService.appendTimelineEvent({
        identityId: existing.identityId,
        customerId: existing.customerId,
        eventCategory: 'SUPPORT',
        eventType: 'SUPPORT_TICKET_RESOLVED',
        title: `Ticket Support ${existing.reference} resolu`,
        description: existing.subject,
        actorUserId,
      });
    }

    return updated;
  }
}

@ApiTags('Customer Support & SLA Helpdesk')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get('tickets')
  @RequirePermissions('support:read')
  listTickets(
    @Query('status') status?: SupportTicketStatus,
    @Query('priority') priority?: PriorityLevel,
    @Query('customerId') customerId?: string,
    @Query('assignedEmployeeId') assignedEmployeeId?: string,
  ) {
    return this.supportService.listTickets({ status, priority, customerId, assignedEmployeeId });
  }

  @Get('tickets/:id')
  @RequirePermissions('support:read')
  getTicket(@Param('id') id: string) {
    return this.supportService.getTicketById(id);
  }

  @Post('tickets')
  @RequirePermissions('support:write')
  @ApiOperation({ summary: 'Open B2B support ticket with AI triage, SLA timer, and timeline logging' })
  createTicket(@Body() body: Record<string, any>, @CurrentUser() user: AuthenticatedUser) {
    return this.supportService.createTicket(body as any, user.id);
  }

  @Post('tickets/:id/messages')
  @RequirePermissions('support:write')
  addMessage(
    @Param('id') id: string,
    @Body() body: { content: string; isInternal?: boolean },
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.supportService.addTicketMessage(id, body, user);
  }

  @Patch('tickets/:id')
  @RequirePermissions('support:write')
  updateTicket(
    @Param('id') id: string,
    @Body() body: Record<string, any>,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.supportService.updateTicket(id, body as any, user.id);
  }
}

@Module({
  imports: [AiModule, AutomationsModule, LifecycleModule],
  controllers: [SupportController],
  providers: [SupportService],
  exports: [SupportService],
})
export class SupportModule {}
