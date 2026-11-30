import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ContractStatus, DocumentCategory, Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { buildPaginationMeta } from '../../common/dto/pagination.dto';
import {
  AuthenticatedUser,
  CurrentUser,
  RequirePermissions,
} from '../../common/decorators/auth.decorators';
import { JwtAuthGuard, PermissionsGuard } from '../../common/guards/rbac.guards';
import {
  CreateContractDto,
  ListDocumentsQueryDto,
  UpdateContractStatusDto,
  UploadDocumentBodyDto,
} from './dto/documents.dto';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const MIME_TO_EXTENSIONS: Record<string, Set<string>> = {
  'application/pdf': new Set(['.pdf']),
  'text/plain': new Set(['.txt', '.log', '.md', '.csv']),
  'text/csv': new Set(['.csv', '.txt']),
  'image/png': new Set(['.png']),
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': new Set(['.docx']),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': new Set(['.xlsx']),
};

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

function validateFileMagicBytes(buffer: Buffer, mimetype: string, originalname: string): void {
  if (!buffer || buffer.length === 0) {
    throw new BadRequestException('Uploaded file is empty');
  }
  const ext = path.extname(originalname || '').toLowerCase();
  const allowedExts = MIME_TO_EXTENSIONS[mimetype];
  if (!allowedExts || (ext && !allowedExts.has(ext))) {
    throw new BadRequestException(`File extension ${ext || '(none)'} does not match MIME type ${mimetype}`);
  }

  const headHex = buffer.subarray(0, 8).toString('hex').toLowerCase();
  const headAscii = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();

  // Block dangerous active/executable payloads regardless of claimed extension/MIME
  if (
    headHex.startsWith('4d5a') || // PE/MZ
    headHex.startsWith('7f454c46') || // ELF
    /^<(?:!doctype|html|script|svg|iframe|object|embed|xml\b)/i.test(headAscii) ||
    headAscii.startsWith('<?php')
  ) {
    throw new BadRequestException('Executable or active markup payloads are forbidden');
  }

  if (mimetype === 'application/pdf' && !buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new BadRequestException('Invalid PDF signature');
  }
  if (mimetype === 'image/png' && !headHex.startsWith('89504e470d0a1a0a')) {
    throw new BadRequestException('Invalid PNG file signature');
  }
  if (mimetype === 'image/jpeg' && !headHex.startsWith('ffd8ff')) {
    throw new BadRequestException('Invalid JPEG file signature');
  }
  if (
    (mimetype.endsWith('.document') || mimetype.endsWith('.sheet')) &&
    !headHex.startsWith('504b0304')
  ) {
    throw new BadRequestException('Invalid Office OOXML ZIP signature');
  }
}

@Injectable()
export class DocumentsService {
  private readonly storageDir: string;

  constructor(private readonly prisma: PrismaService) {
    this.storageDir = path.resolve(process.env.STORAGE_LOCAL_DIR || './uploads');
    fs.mkdirSync(this.storageDir, { recursive: true });
  }

  private async nextCode(prefix: string, countFn: () => Promise<number>): Promise<string> {
    return this.prisma.nextDocumentReference(prefix, countFn);
  }

  async listDocuments(
    query: {
      page?: number;
      pageSize?: number;
      category?: DocumentCategory;
      customerId?: string;
      sessionId?: string;
      search?: string;
    },
    user: AuthenticatedUser,
  ) {
    const page = Number(query.page || 1);
    const pageSize = Math.min(100, Number(query.pageSize || 25));
    const canSeeFinance =
      user.roles.includes('SUPER_ADMIN') ||
      user.roles.includes('COMPANY_OWNER') ||
      user.permissions.includes('finance:read') ||
      user.permissions.includes('contracts:read');

    const where: Prisma.DocumentWhereInput = {
      deletedAt: null,
      ...(query.category ? { category: query.category } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.sessionId ? { sessionId: query.sessionId } : {}),
      ...(!canSeeFinance
        ? {
            category: {
              notIn: [
                DocumentCategory.INVOICE_PDF,
                DocumentCategory.QUOTATION_PDF,
                DocumentCategory.CONTRACT,
              ],
            },
          }
        : {}),
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { filename: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.document.count({ where }),
      this.prisma.document.findMany({
        where,
        include: {
          customer: { select: { id: true, customerCode: true, displayName: true } },
          uploadedBy: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return { items, meta: buildPaginationMeta(total, page, pageSize) };
  }

  async uploadDocument(
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined,
    meta: {
      title: string;
      category: DocumentCategory;
      parentDocumentId?: string;
      customerId?: string;
      companyId?: string;
      leadId?: string;
      sessionId?: string;
      quotationId?: string;
      invoiceId?: string;
    },
    user: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('File upload payload is missing');
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(`Unsupported MIME type: ${file.mimetype}`);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestException('File exceeds 15 MB limit');
    }
    validateFileMagicBytes(file.buffer, file.mimetype, file.originalname);

    const sha256Hash = createHash('sha256').update(file.buffer).digest('hex');
    const safeExt = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    const storedName = `${randomUUID()}${safeExt}`;
    const fullPath = path.join(this.storageDir, storedName);
    fs.writeFileSync(fullPath, file.buffer);

    let version = 1;
    if (meta.parentDocumentId) {
      const parent = await this.prisma.document.findUnique({
        where: { id: meta.parentDocumentId },
      });
      if (parent) {
        version = parent.version + 1;
      }
    }

    const financeCategories: DocumentCategory[] = [
      DocumentCategory.INVOICE_PDF,
      DocumentCategory.QUOTATION_PDF,
      DocumentCategory.CONTRACT,
    ];
    const accessPermission = financeCategories.includes(meta.category)
      ? 'finance:read'
      : 'documents:read';

    const doc = await this.prisma.document.create({
      data: {
        title: meta.title?.trim() || file.originalname,
        category: meta.category || DocumentCategory.INTERNAL,
        filename: path.basename(file.originalname),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        sha256Hash,
        storagePath: storedName,
        version,
        parentDocumentId: meta.parentDocumentId || null,
        accessPermission,
        customerId: meta.customerId || null,
        companyId: meta.companyId || null,
        leadId: meta.leadId || null,
        sessionId: meta.sessionId || null,
        quotationId: meta.quotationId || null,
        invoiceId: meta.invoiceId || null,
        uploadedById: user.id,
      },
    });

    await this.prisma.documentAccessLog.create({
      data: {
        documentId: doc.id,
        userId: user.id,
        action: version > 1 ? 'NEW_VERSION' : 'UPLOAD',
        ipAddress: ipAddress || null,
      },
    });

    return doc;
  }

  async resolveDownload(documentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id: documentId, deletedAt: null },
      include: { accessLogs: { orderBy: { createdAt: 'desc' }, take: 20 } },
    });
    if (!doc) throw new NotFoundException('Document not found');

    const isSuper =
      user.roles.includes('SUPER_ADMIN') || user.roles.includes('COMPANY_OWNER');
    if (
      !isSuper &&
      !user.permissions.includes(doc.accessPermission) &&
      !(doc.category === DocumentCategory.CONTRACT && user.permissions.includes('contracts:read'))
    ) {
      throw new ForbiddenException('Insufficient permissions to access this document');
    }

    const fullPath = path.join(this.storageDir, path.basename(doc.storagePath));
    if (!fs.existsSync(fullPath)) {
      throw new NotFoundException('Stored file missing on disk');
    }

    await this.prisma.documentAccessLog.create({
      data: {
        documentId: doc.id,
        userId: user.id,
        action: 'DOWNLOAD',
        ipAddress: ipAddress || null,
      },
    });

    return { doc, fullPath };
  }

  async softDelete(documentId: string, user: AuthenticatedUser, ipAddress?: string) {
    const doc = await this.prisma.document.findFirst({ where: { id: documentId, deletedAt: null } });
    if (!doc) throw new NotFoundException('Document not found');
    const isAdmin =
      user.roles.includes('SUPER_ADMIN') || user.roles.includes('COMPANY_OWNER');
    if (
      doc.accessPermission &&
      !isAdmin &&
      !user.permissions.includes(doc.accessPermission)
    ) {
      throw new ForbiddenException(
        `Missing required permission ${doc.accessPermission} to delete this document`,
      );
    }
    await this.prisma.document.update({
      where: { id: documentId },
      data: { deletedAt: new Date() },
    });
    await this.prisma.documentAccessLog.create({
      data: {
        documentId,
        userId: user.id,
        action: 'DELETE',
        ipAddress: ipAddress || null,
      },
    });
    return { deleted: true };
  }

  // --- Corporate Training & CSF Contracts Management ---

  async listContracts(query: { customerId?: string; status?: ContractStatus }) {
    return this.prisma.contract.findMany({
      where: {
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true, ice: true } },
        owner: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async createContract(
    input: {
      customerId: string;
      companyId?: string;
      opportunityId?: string;
      quotationId?: string;
      sessionId?: string;
      documentId?: string;
      contractType?: string;
      title: string;
      valueHtMad: number;
      taxRatePercent?: number;
      startDate?: string;
      endDate?: string;
      notes?: string;
    },
    user: AuthenticatedUser,
  ) {
    if (!input.customerId || !input.title?.trim()) {
      throw new BadRequestException('customerId and contract title are required');
    }
    const customer = await this.prisma.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new NotFoundException('Customer not found');

    const reference = await this.nextCode('CTR', () => this.prisma.contract.count());
    const valueHt = Number(input.valueHtMad || 0);
    const taxRate = input.taxRatePercent !== undefined ? Number(input.taxRatePercent) : 20;
    const totalTtc = Number((valueHt * (1 + taxRate / 100)).toFixed(2));

    const contract = await this.prisma.contract.create({
      data: {
        reference,
        customerId: customer.id,
        companyId: input.companyId || customer.companyId || null,
        opportunityId: input.opportunityId || null,
        quotationId: input.quotationId || null,
        sessionId: input.sessionId || null,
        documentId: input.documentId || null,
        contractType: input.contractType || 'CORPORATE_TRAINING',
        title: input.title.trim(),
        valueHtMad: valueHt,
        taxRatePercent: taxRate,
        totalTtcMad: totalTtc,
        status: ContractStatus.DRAFT,
        startDate: input.startDate ? new Date(input.startDate) : new Date(),
        endDate: input.endDate ? new Date(input.endDate) : null,
        ownerId: user.id,
        notes: input.notes || '',
      },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true } },
      },
    });

    const identity = await this.prisma.customerIdentity.findUnique({
      where: { customerId: customer.id },
    });
    await this.prisma.customerTimelineEvent.create({
      data: {
        identityId: identity?.id || null,
        customerId: customer.id,
        opportunityId: input.opportunityId || null,
        eventCategory: 'CONTRACT',
        eventType: 'CONTRACT_CREATED',
        title: `Contrat ${contract.reference} cree : ${contract.title}`,
        description: `Montant TTC: ${totalTtc} MAD (${contract.contractType})`,
        actorUserId: user.id,
      },
    });

    return contract;
  }

  async updateContractStatus(
    contractId: string,
    input: { status: ContractStatus; signedByName?: string; notes?: string },
    user: AuthenticatedUser,
  ) {
    const existing = await this.prisma.contract.findUnique({ where: { id: contractId } });
    if (!existing) throw new NotFoundException('Contract not found');

    const isActivated = input.status === ContractStatus.ACTIVE && !existing.signedAt;
    const updated = await this.prisma.contract.update({
      where: { id: contractId },
      data: {
        status: input.status,
        ...(isActivated ? { signedAt: new Date() } : {}),
        ...(input.signedByName ? { signedByName: input.signedByName } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      include: {
        customer: { select: { id: true, customerCode: true, displayName: true } },
      },
    });

    if (isActivated) {
      const identity = await this.prisma.customerIdentity.findUnique({
        where: { customerId: existing.customerId },
      });
      await this.prisma.customerTimelineEvent.create({
        data: {
          identityId: identity?.id || null,
          customerId: existing.customerId,
          eventCategory: 'CONTRACT',
          eventType: 'CONTRACT_SIGNED',
          title: `Contrat ${existing.reference} signe et actif`,
          description: input.signedByName ? `Signataire : ${input.signedByName}` : 'Contrat valide',
          actorUserId: user.id,
        },
      });
    }

    return updated;
  }
}

@ApiTags('Documents Vault & Corporate Contracts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Get()
  @RequirePermissions('documents:read')
  list(@Query() query: ListDocumentsQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.documentsService.listDocuments(query, user);
  }

  @Post('upload')
  @RequirePermissions('documents:write')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  @ApiOperation({ summary: 'Upload validated file with SHA-256 checksum, magic-byte verification, versioning, and access log' })
  upload(
    @UploadedFile() file: any,
    @Body() body: UploadDocumentBodyDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.documentsService.uploadDocument(file, body as any, user, req.ip);
  }

  @Get('contracts')
  @RequirePermissions('contracts:read')
  listContracts(
    @Query('customerId') customerId?: string,
    @Query('status') status?: ContractStatus,
  ) {
    return this.documentsService.listContracts({ customerId, status });
  }

  @Post('contracts')
  @RequirePermissions('contracts:write')
  @ApiOperation({ summary: 'Create corporate training, CSF tripartite, or consulting contract' })
  createContract(@Body() body: CreateContractDto, @CurrentUser() user: AuthenticatedUser) {
    return this.documentsService.createContract(body as any, user);
  }

  @Patch('contracts/:id')
  @RequirePermissions('contracts:write')
  updateContract(
    @Param('id') id: string,
    @Body() body: UpdateContractStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.documentsService.updateContractStatus(id, body as any, user);
  }

  @Get(':id/download')
  @RequirePermissions('documents:read')
  async download(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { doc, fullPath } = await this.documentsService.resolveDownload(id, user, req.ip);
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(path.basename(doc.filename))}"`,
    );
    const stream = fs.createReadStream(fullPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ success: false, data: null, error: { code: 'HTTP_500', message: 'Failed to stream file' } });
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  }

  @Delete(':id')
  @RequirePermissions('documents:write')
  remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.documentsService.softDelete(id, user, req.ip);
  }
}

@Module({
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
