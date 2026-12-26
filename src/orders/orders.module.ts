import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersService } from './orders.service';
import { OrderReturnsService } from './order-returns.service';
import { LipaReviewService } from './lipa-review.service';
import { OrdersController } from './orders.controller';
import { Order } from './entities/order.entity';
import { OrderReturn, OrderReturnItem, OrderReturnCustodyEvent } from './entities/order-return.entity';
import { OrderReturnTransportAssignment } from './entities/order-return-transport-assignment.entity';
import { CheckoutRequest, CheckoutRequestLine } from './entities/checkout-request.entity';
import { Payout } from '../payouts/entities/payout.entity';
import { Parcel, ParcelTracking } from '../super-agents/entities/parcel.entity';
import { ParcelCustodyEvent } from '../super-agents/entities/parcel-custody-event.entity';
import { SuperAgent } from '../super-agents/entities/super-agent.entity';
import { Agent } from '../agents/entities/agent.entity';
import { AgentTransaction } from '../agents/entities/agent-transaction.entity';
import { ProductsModule } from '../products/products.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ParcelCollectionsModule } from '../parcel-collections/parcel-collections.module';
import { BusinessModule } from '../business/business.module';
import { ReputationModule } from '../reputation/reputation.module';
import { User } from '../users/entities/user.entity';
import { SmsModule } from '../sms/sms.module';
import { Review } from '../store/review.entity';
import { WalletModule } from '../wallet/wallet.module';
import { CommerceProfilesModule } from '../commerce-profiles/commerce-profiles.module';
import { TransportAssignment } from '../transport/entities/transport-assignment.entity';
import { TransportProvider } from '../transport/entities/transport-provider.entity';
import { ActivityModule } from '../activity/activity.module';
import { IdentityModule } from '../identity/identity.module';
import { ClassifiedInvoiceRequest } from '../classifieds/entities/classified-invoice-request.entity';
import { Classified } from '../classifieds/entities/classified.entity';
import { CodModule } from '../cod/cod.module';
import { Brand } from '../brands/entities/brand.entity';
import { CommunicationModule } from '../communication/communication.module';
import { PaymentCoreModule } from '../payments/payment-core.module';
import { ShipmentsModule } from '../shipments/shipments.module';
import { TransportModule } from '../transport/transport.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderReturn,
      OrderReturnItem,
      OrderReturnCustodyEvent,
      OrderReturnTransportAssignment,
      CheckoutRequest,
      CheckoutRequestLine,
      Payout,
      Parcel,
      ParcelTracking,
      ParcelCustodyEvent,
      SuperAgent,
      Agent,
      AgentTransaction,
      User,
      Review,
      TransportAssignment,
      TransportProvider,
      // Repo-only (not importing ClassifiedsModule, which already imports
      // OrdersModule — would be circular) — same pattern SuperAgentsModule
      // already uses for Order/Payment/Sale. Lets markClassifiedSoldIfLinked()
      // trace a completed order back to its originating classified listing.
      ClassifiedInvoiceRequest,
      Classified,
      // Repo-only for the brand-name snapshot at order creation — see
      // Order.brandNameSnapshot. Not importing BrandsModule since only the
      // repository is needed here (same pattern as ClassifiedInvoiceRequest/
      // Classified above).
      Brand,
    ]),
    ProductsModule,
    InvoicesModule,
    // One shipment engine: a marketplace order is started by ShipmentActivationService.
    ShipmentsModule,
    // Delivery prices at checkout come from the shipment engine (owner 2026-10-25:
    // "seller should no longer set price").
    TransportModule,
    NotificationsModule,
    ParcelCollectionsModule, // ← Fix #1: enables collection request on order creation
    SmsModule,
    BusinessModule,
    ReputationModule,
    WalletModule,
    CommerceProfilesModule,
    // No ScheduleModule.forRoot() here: AppModule's single, global set-up runs
    // this module's @Cron jobs (KNOWN_FAULTS.md #10).
    ActivityModule,
    IdentityModule,
    CodModule,
    CommunicationModule,
    PaymentCoreModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService, LipaReviewService, OrderReturnsService],
  exports: [OrdersService],
})
export class OrdersModule {}
