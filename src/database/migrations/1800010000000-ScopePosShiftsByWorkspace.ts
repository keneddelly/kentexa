import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * POS shift identity includes the business workspace. Existing open shifts are
 * preserved; the replacement partial unique index allows one open shift per
 * seller, workspace (including legacy NULL workspace), and cashier.
 */
export class ScopePosShiftsByWorkspace1800010000000 implements MigrationInterface {
  name = 'ScopePosShiftsByWorkspace1800010000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS public."UQ_pos_shift_open"`);
    await q.query(`CREATE UNIQUE INDEX "UQ_pos_shift_open"
      ON public.pos_shift ("sellerId", COALESCE("workspaceId", 0), "openedByUserId")
      WHERE status = 'open'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS public."UQ_pos_shift_open"`);
    await q.query(`CREATE UNIQUE INDEX "UQ_pos_shift_open"
      ON public.pos_shift ("sellerId", "openedByUserId")
      WHERE status = 'open'`);
  }
}
