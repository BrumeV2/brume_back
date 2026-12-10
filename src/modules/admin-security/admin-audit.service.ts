import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { sanitizeAuditMetadata } from './audit-sanitizer';
import {
  AdminAuditLogItemDto,
  AdminAuditLogPageDto,
  AdminAuditLogQueryDto,
} from './dto/admin-audit-log.dto';
import {
  AdminAuditLog,
  AuditActorType,
  AuditResourceType,
} from './entities/admin-audit-log.entity';

export interface RecordAdminAuditInput {
  actorId: string | null;
  actorType?: AuditActorType;
  action: string;
  resourceType: AuditResourceType;
  resourceId: string;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
}

@Injectable()
export class AdminAuditService {
  private readonly logger = new Logger(AdminAuditService.name);

  constructor(
    @InjectRepository(AdminAuditLog)
    private readonly auditRepo: Repository<AdminAuditLog>,
  ) {}

  async record(
    input: RecordAdminAuditInput,
    manager?: EntityManager,
  ): Promise<AdminAuditLog> {
    const repo = manager
      ? manager.getRepository(AdminAuditLog)
      : this.auditRepo;
    const sanitizedMetadata = sanitizeAuditMetadata(input.metadata);
    const entity = repo.create({
      actorId: input.actorId,
      actorType: input.actorType ?? 'ADMIN',
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      metadata: sanitizedMetadata,
      requestId: input.requestId ?? null,
    });
    const saved = await repo.save(entity);

    this.logger.log(
      JSON.stringify({
        event: 'ADMIN_AUDIT_RECORDED',
        auditId: saved.id,
        actorId: saved.actorId,
        actorType: saved.actorType,
        action: saved.action,
        resourceType: saved.resourceType,
        resourceId: saved.resourceId,
        message: `Operation administrateur consignee (${saved.action})`,
      }),
    );

    return saved;
  }

  async list(query: AdminAuditLogQueryDto): Promise<AdminAuditLogPageDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const qb = this.auditRepo
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.resourceType) {
      qb.andWhere('log.resourceType = :resourceType', {
        resourceType: query.resourceType,
      });
    }
    if (query.action) {
      qb.andWhere('log.action = :action', { action: query.action });
    }
    if (query.actorId) {
      qb.andWhere('log.actorId = :actorId', { actorId: query.actorId });
    }

    const [rows, total] = await qb.getManyAndCount();
    const data: AdminAuditLogItemDto[] = rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      actorId: row.actorId,
      actorType: row.actorType,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      metadata: row.metadata,
      requestId: row.requestId,
    }));

    return {
      data,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }
}
