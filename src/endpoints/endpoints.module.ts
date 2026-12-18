import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SigningModule } from '../signing/signing.module';
import { EndpointsController } from './endpoints.controller';
import { EndpointsService } from './endpoints.service';
import { ProtectedDemoGuard } from './protected-demo.guard';

@Module({
  imports: [AuthModule, SigningModule],
  controllers: [EndpointsController],
  providers: [EndpointsService, ProtectedDemoGuard],
})
export class EndpointsModule {}
