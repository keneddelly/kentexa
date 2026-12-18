import {Body,Controller,Get,Param,ParseIntPipe,Patch,Post,Query,UseGuards} from '@nestjs/common';
import {JwtAuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import {UserRole} from '../users/entities/user.entity';
import {AudienceSubscribersService} from './audience-subscribers.service';
@Controller('audience-subscribers')
@UseGuards(JwtAuthGuard,RolesGuard)
@Roles(UserRole.ADMIN)
export class AudienceSubscribersController{
  constructor(private readonly service:AudienceSubscribersService){}
  @Get('admin') list(@Query('search') search?:string,@Query('status') status?:string,@Query('consentStatus') consentStatus?:string,@Query('limit') limit?:string,@Query('offset') offset?:string){
    return this.service.adminList({search,status,consentStatus,limit:Number(limit)||50,offset:Number(offset)||0});
  }
  @Post('admin/import') import(@Body() body:any){return this.service.importLegacy(body?.rows);}
  @Patch('admin/bulk-consent') bulkConsent(@Body() body:any){return this.service.bulkReviewConsent(body);}
  @Patch('admin/:id/consent') consent(@Param('id',ParseIntPipe) id:number,@Body() body:any){return this.service.reviewConsent(id,body);}
  @Patch('admin/:id/status') status(@Param('id',ParseIntPipe) id:number,@Body('status') status:string){return this.service.setStatus(id,status);}
}