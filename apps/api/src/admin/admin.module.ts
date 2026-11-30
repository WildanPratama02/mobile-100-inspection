import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MasterDataModule } from '../master-data/master-data.module';
import { AccountsAdminController } from './accounts/accounts-admin.controller';
import { AccountsAdminService } from './accounts/accounts-admin.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthService } from './admin-auth.service';
import { AdminDb } from './admin-db';
import { AdminTokens } from './admin-session';
import { AdminGuard } from './admin.guard';
import { MasterAdminController } from './master/master-admin.controller';
import { MasterAdminService } from './master/master-admin.service';
import { MasterImportsService } from './master/master-imports.service';
import { RevisionsAdminController } from './submissions/revisions-admin.controller';
import { RevisionsAdminService } from './submissions/revisions-admin.service';
import { SubmissionsAdminController } from './submissions/submissions-admin.controller';
import { SubmissionsAdminService } from './submissions/submissions-admin.service';

/**
 * `AdminModule` of doc 03 §5.1: the admin API of doc 04 §8. T3b.1 brings the session (login, logout, `/me`, own
 * password) and `AdminGuard`, bound globally by `AppModule` after the tablet guards; T3b.2 the master data and its
 * imports; T3b.3 the submissions (list, detail, photos, CSV export), the admin accounts and the audit log;
 * T9.3 the corrections of a submission (ADR-024).
 */
@Module({
  imports: [AuthModule, MasterDataModule],
  controllers: [
    AdminAuthController,
    // Register DELETE /submissions/:id before the generic DELETE /:entity/:id.
    SubmissionsAdminController,
    MasterAdminController,
    RevisionsAdminController,
    AccountsAdminController,
  ],
  providers: [
    AdminTokens,
    AdminDb,
    AdminAuthService,
    AdminGuard,
    MasterAdminService,
    MasterImportsService,
    SubmissionsAdminService,
    RevisionsAdminService,
    AccountsAdminService,
  ],
  // `AdminTokens` also for `DeviceThrottlerGuard`, which picks the photo bucket by the session cookie.
  exports: [AdminGuard, AdminTokens],
})
export class AdminModule {}
