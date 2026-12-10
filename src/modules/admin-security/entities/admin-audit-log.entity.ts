import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from '../../users/entities/user.entity';

export type AuditActorType = 'ADMIN' | 'CLI_SYSTEM';

export const AUDIT_RESOURCE_TYPES = [
  'product',
  'stock',
  'order',
  'refund',
  'user',
  'content',
  'mail',
  'admin_access',
] as const;
export type AuditResourceType = (typeof AUDIT_RESOURCE_TYPES)[number];

@Entity('admin_audit_logs')
@Index('IDX_admin_audit_logs_created_at', ['createdAt'])
@Index('IDX_admin_audit_logs_resource', ['resourceType', 'resourceId'])
@Index('IDX_admin_audit_logs_actor_id', ['actorId'])
@Index('IDX_admin_audit_logs_action', ['action'])
export class AdminAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @Column({ name: 'actor_id', type: 'uuid', nullable: true })
  actorId!: string | null;

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'actor_id',
    foreignKeyConstraintName: 'FK_admin_audit_logs_actor',
  })
  actor?: Relation<User> | null;

  @Column({
    name: 'actor_type',
    type: 'varchar',
    length: 20,
    default: 'ADMIN',
  })
  actorType!: AuditActorType;

  @Column({ type: 'varchar', length: 80 })
  action!: string;

  @Column({ name: 'resource_type', type: 'varchar', length: 60 })
  resourceType!: AuditResourceType;

  @Column({ name: 'resource_id', type: 'varchar', length: 100 })
  resourceId!: string;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  metadata!: Record<string, unknown>;

  @Column({ name: 'request_id', type: 'varchar', length: 64, nullable: true })
  requestId!: string | null;
}
