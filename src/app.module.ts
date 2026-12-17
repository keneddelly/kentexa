import { SlowQueryLogger } from './metrics/slow-query.logger';
import { TrafficModule } from './traffic/traffic.module';
import { SLOW_QUERY_MS } from './metrics/request-metrics';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { AccountThrottlerGuard } from './auth/account-throttler.guard';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { TrainingModeInterceptor } from './super-agents/training-mode.interceptor';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ClassifiedsModule } from './classifieds/classifieds.module';
import { ProductsModule } from './products/products.module';
import { CategoriesModule } from './categories/categories.module';
import { CommerceProfilesModule } from './commerce-profiles/commerce-profiles.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { UploadModule } from './upload/upload.module';
import { InvoicesModule } from './invoices/invoices.module';
import { InventoryModule } from './inventory/inventory.module';
import { SalesModule } from './sales/sales.module';
import { SellerModule } from './seller/seller.module';
import { IdentityModule } from './identity/identity.module';
import { AgentsModule } from './agents/agents.module';
import { AgentOrdersModule } from './agent-orders/agent-orders.module';
import { PayoutsModule } from './payouts/payouts.module';
import { StoreModule } from './store/store.module';
import { SmsModule } from './sms/sms.module';
import { MailModule } from './mail/mail.module';
import { ShippingModule } from './shipping/shipping.module';
import { DisputesModule } from './disputes/disputes.module';
import { ParcelCollectionsModule } from './parcel-collections/parcel-collections.module';
import { TzPricingModule } from './tz-location/tz-pricing.module';
import { BusinessModule } from './business/business.module';
import { NotificationsModule } from './notifications/notifications.module';
import { TransportModule } from './transport/transport.module';
import { SuperAgentCommissionModule } from './super-agent-commission/super-agent-commission.module';
import { ReputationModule } from './reputation/reputation.module';
import { WalletModule } from './wallet/wallet.module';
import { FeedModule } from './feed/feed.module';
import { LiveDiscussionsModule } from './live-discussions/live-discussions.module';
import { OffersModule } from './offers/offers.module';
import { PickupPointsModule } from './pickup-points/pickup-points.module';
import { ServicesModule } from './services/services.module';
import { TzLocationModule } from './tz-location/tz-location.module';
import { LocationIntelligenceModule } from './location-intelligence/location-intelligence.module';
import { SuperAgentsModule } from './super-agents/super-agents.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { BodaRatesModule } from './boda-rates/boda-rates.module';
import { KentexaFeeModule } from './kentexa-fee/kentexa-fee.module';
import { TeamInvitationsModule } from './team-invitations/team-invitations.module';
import { ContactModule } from './contact/contact.module';
import { ServiceProvidersModule } from './service-providers/service-providers.module';
import { EarlyAccessModule } from './early-access/early-access.module';
import { SearchModule } from './search/search.module';
import { ShipmentsModule } from './shipments/shipments.module';
import { DispatchRemindersModule } from './dispatch-reminders/dispatch-reminders.module';
import { SchedulingCheckModule } from './scheduling/scheduling-check.module';
import { BrandsModule } from './brands/brands.module';
import { WarrantyModule } from './warranty/warranty.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { GrowthModule } from './growth/growth.module';
import { GuideModule } from './guide/guide.module';
import { SuggestionsModule } from './suggestions/suggestions.module';
import { SaleOffersModule } from './pricing/sale-offers.controller';
import { ActivityModule } from './activity/activity.module';
import { BehaviourModule } from './behaviour/behaviour.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { ListingStatsModule } from './listing-stats/listing-stats.module';
import { AdminIntelligenceModule } from './admin-intelligence/admin-intelligence.module';
import { SellingCapabilityModule } from './selling-capability/selling-capability.module';
import { PoliciesModule } from './policies/policies.module';
import { ShareModule } from './share/share.module';
import { RoleContextModule } from './role-context/role-context.module';
import { CommunicationFeatureFlagsModule } from './communication/communication-feature-flags.module';
import { OwnershipFeatureFlagsModule } from './ownership/ownership-feature-flags.module';
import { PartnerInvitationsModule } from './partner-invitations/partner-invitations.module';
import { AdvertisersModule } from './advertisers/advertisers.module';
import { ResaleModule } from './resale/resale.module';
import { StorefrontModule } from './storefront/storefront.module';
import { FoodOrdersModule } from './food-orders/food-orders.module';
import { QuoteRequestsModule } from './quote-requests/quote-requests.module';
import { SellerAgentPartnersModule } from './partner-invitations/seller-agent-partners.module';
import { VersionController } from './version.controller';

export const allowDevelopmentSchemaSync =
  process.env.NODE_ENV === 'development' &&
  process.env.TYPEORM_SYNCHRONIZE === 'true';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // The ONLY scheduler set-up in the application (global). Never add another
    // ScheduleModule.forRoot() in a feature module: each extra one runs every
    // @Cron job again (KNOWN_FAULTS.md #10). Checked by schedule-setup.spec.ts
    // and, at start-up, by SchedulingCheckModule.
    ScheduleModule.forRoot(),
    SchedulingCheckModule,
    // Traffic step 2 (issue #368): the emergency switch.
    TrafficModule,
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USERNAME || 'postgres',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'kentexa',
      autoLoadEntities: true,
      synchronize: allowDevelopmentSchemaSync,
      extra: {
        query_timeout: 30000,
        statement_timeout: 30000,
        // Traffic (issue #368): how many queries can run at once. Same as the driver's default
        // (10) unless DB_POOL_MAX says otherwise; must stay under the database plan's limit.
        max: Math.min(Math.max(parseInt(process.env.DB_POOL_MAX || '10', 10) || 10, 2), 50),
      },
      // Traffic (issue #368): queries slower than 1 s are counted for GET /version/health.
      maxQueryExecutionTime: SLOW_QUERY_MS,
      logger: new SlowQueryLogger(),
    }),
    SmsModule,
    MailModule,
    AuthModule,
    UsersModule,
    ClassifiedsModule,
    ProductsModule,
    CategoriesModule,
    CommerceProfilesModule,
    OrdersModule,
    PaymentsModule,
    UploadModule,
    InvoicesModule,
    InventoryModule,
    SalesModule,
    SellerModule,
    IdentityModule,
    AgentsModule,
    AgentOrdersModule,
    PayoutsModule,
    ShippingModule,
    SuperAgentsModule,
    TzLocationModule,
    LocationIntelligenceModule,
    BusinessModule,
    NotificationsModule,
    TransportModule,
    SuperAgentCommissionModule,
    ReputationModule,
    WalletModule,
    FeedModule,
    LiveDiscussionsModule,
    OffersModule,
    PickupPointsModule,
    ServicesModule,
    TzPricingModule,
    StoreModule,
    DisputesModule,
    ParcelCollectionsModule,
    AnalyticsModule,
    AnnouncementsModule,
    BrandsModule,
    WarrantyModule,
    BodaRatesModule,
    KentexaFeeModule,
    TeamInvitationsModule,
    ContactModule,
    ServiceProvidersModule,
    EarlyAccessModule,
    SearchModule,
    ShipmentsModule,
    DispatchRemindersModule,
    AuditLogModule,
    GrowthModule,
    GuideModule,
    SuggestionsModule,
    SaleOffersModule,
    ActivityModule,
    BehaviourModule,
    RecommendationsModule,
    ListingStatsModule,
    AdminIntelligenceModule,
    SellingCapabilityModule,
    PoliciesModule,
    ShareModule,
    RoleContextModule,
    CommunicationFeatureFlagsModule,
    OwnershipFeatureFlagsModule,
    PartnerInvitationsModule,
    AdvertisersModule,
    ResaleModule,
    StorefrontModule,
    FoodOrdersModule,
    QuoteRequestsModule,
    SellerAgentPartnersModule,
    // Blanket default rate limit — most controllers had none at all (only
    // auth/transport/search/early-access separately registered their own
    // tighter ThrottlerModule + guard). This adds a global floor via
    // APP_GUARD below without touching those already-protected modules;
    // their own local guard still applies on top, just tighter.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 100 }]),
  ],
  controllers: [VersionController],
  providers: [
    { provide: APP_GUARD, useClass: AccountThrottlerGuard },
    // Training office (ofisi ya mafunzo): no real SMS; the text comes back as trainingSmsPreview.
    { provide: APP_INTERCEPTOR, useClass: TrainingModeInterceptor },
  ],
})
export class AppModule {}
