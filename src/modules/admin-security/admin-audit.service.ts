import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { PaginatedResponseDto } from '../../common/dto/paginated-response.dto';
import { sanitizeAuditMetadata } from './audit-sanitizer';
import type {
  AdminAuditLogPageDto,
  AdminAuditLogQueryDto,
} from './dto/admin-audit-log.dto';
import {
  AdminAuditLog,
  AuditResourceType,
} from './entities/admin-audit-log.entity';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  resourceType: AuditResourceType;
  resourceId: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
}

@Injectable()
export class AdminAuditService {
  private readonly logger = new Logger(AdminAuditService.name);

  constructor(private readonly dataSource: DataSource) {}

  // Passer le manager de la transaction métier : pas de modification sans trace
  async record(
    entry: AuditEntry,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<void> {
    const { id } = await manager.save(
      manager.create(AdminAuditLog, {
        ...entry,
        actorType: entry.actorId ? 'ADMIN' : 'CLI_SYSTEM',
        metadata: sanitizeAuditMetadata(entry.metadata),
      }),
    );
    this.logger.log(
      JSON.stringify({
        event: 'ADMIN_AUDIT_RECORDED',
        auditId: id,
        actorId: entry.actorId,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
      }),
    );
  }

  async list({
    page,
    limit,
    resourceType,
    action,
    actorId,
  }: AdminAuditLogQueryDto): Promise<AdminAuditLogPageDto> {
    const [rows, total] = await this.dataSource.manager.findAndCount(
      AdminAuditLog,
      {
        // TypeORM refuse les valeurs undefined dans where
        where: {
          ...(resourceType && { resourceType }),
          ...(action && { action }),
          ...(actorId && { actorId }),
        },
        order: { createdAt: 'DESC', id: 'DESC' },
        skip: (page - 1) * limit,
        take: limit,
      },
    );
    return new PaginatedResponseDto(rows, total, { page, limit });
  }
}
