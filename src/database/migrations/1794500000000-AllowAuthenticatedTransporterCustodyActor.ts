import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Shehena transporter confirmation is authenticated by a Kentexa transport
 * provider account. Preserve both the acting user and provider identity in
 * immutable custody evidence without misclassifying the request as a webhook.
 */
export class AllowAuthenticatedTransporterCustodyActor1794500000000 implements MigrationInterface {
  name = 'AllowAuthenticatedTransporterCustodyActor1794500000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE public.parcel_custody_event
      DROP CONSTRAINT IF EXISTS "CHK_parcel_custody_actor"`);
    await queryRunner.query(`
      ALTER TABLE public.parcel_custody_event
      ADD CONSTRAINT "CHK_parcel_custody_actor" CHECK (
        ("actorSource" = 'account_role' AND "actorUserId" IS NOT NULL
          AND "actorAccountRoleId" IS NOT NULL AND "actorRoleType" IS NOT NULL
          AND "actorProviderId" IS NULL)
        OR ("actorSource" = 'system' AND "actorUserId" IS NULL
          AND "actorAccountRoleId" IS NULL AND "actorRoleType" IS NULL
          AND "actorWorkspaceId" IS NULL AND "actorProviderId" IS NULL)
        OR ("actorSource" = 'provider_webhook' AND "actorProviderId" IS NOT NULL
          AND "actorUserId" IS NULL AND "actorAccountRoleId" IS NULL
          AND "actorRoleType" IS NULL AND "actorWorkspaceId" IS NULL)
        OR ("actorSource" = 'transport_provider' AND "actorUserId" IS NOT NULL
          AND "actorProviderId" IS NOT NULL AND "actorAccountRoleId" IS NULL
          AND "actorRoleType" IS NULL AND "actorWorkspaceId" IS NULL)
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Prevent a concurrent custody insert between the evidence check and
    // restoring the old actor constraint.
    await queryRunner.query(`LOCK TABLE public.parcel_custody_event IN ACCESS EXCLUSIVE MODE`);
    // Refuse rollback while authenticated transporter custody exists.
    const rows: { exists: boolean }[] = await queryRunner.query(`
      SELECT EXISTS (SELECT 1 FROM public.parcel_custody_event
        WHERE "actorSource" = 'transport_provider') AS "exists"`);
    if (rows[0]?.exists) {
      throw new Error('Cannot revert authenticated transporter custody actor constraint while evidence exists');
    }
    await queryRunner.query(`ALTER TABLE public.parcel_custody_event
      DROP CONSTRAINT IF EXISTS "CHK_parcel_custody_actor"`);
    await queryRunner.query(`
      ALTER TABLE public.parcel_custody_event
      ADD CONSTRAINT "CHK_parcel_custody_actor" CHECK (
        ("actorSource" = 'account_role' AND "actorUserId" IS NOT NULL
          AND "actorAccountRoleId" IS NOT NULL AND "actorRoleType" IS NOT NULL
          AND "actorProviderId" IS NULL)
        OR ("actorSource" = 'system' AND "actorUserId" IS NULL
          AND "actorAccountRoleId" IS NULL AND "actorRoleType" IS NULL
          AND "actorWorkspaceId" IS NULL AND "actorProviderId" IS NULL)
        OR ("actorSource" = 'provider_webhook' AND "actorProviderId" IS NOT NULL
          AND "actorUserId" IS NULL AND "actorAccountRoleId" IS NULL
          AND "actorRoleType" IS NULL AND "actorWorkspaceId" IS NULL)
      )`);
  }
}